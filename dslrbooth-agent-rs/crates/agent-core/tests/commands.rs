//! Ported from command-retry-until-ready.test.ts, command-active-job-id.test.ts
//! and the handler half of config-reload.test.ts. Time is tokio's paused clock.

use std::collections::VecDeque;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_core::commands::{CommandHandler, Port, NAK_BUSY, NAK_INACTIVE, NAK_LOCAL_SESSION};
use agent_core::config::{parse_config_values, ConfigValues};
use agent_core::dslrbooth::ApiResult;
use agent_core::live_config::{LiveConfig, LiveHooks};
use agent_core::messages::handle_service_message;
use serde_json::{json, Value};

const BUSY: &str = "The booth is not on the start screen";

type Hook = Box<dyn Fn(&Fake) + Send + Sync>;

#[derive(Default)]
struct Fake {
    results: Mutex<VecDeque<ApiResult>>,
    sent: Mutex<Vec<Value>>,
    displays: Mutex<Vec<Value>>,
    opened: AtomicU64,
    stamps: Mutex<Vec<Option<Value>>>,
    job_seen_in_start: Mutex<Vec<Option<Value>>>,
    start_calls: AtomicU64,
    local: AtomicU64,
    connection: AtomicU64,
    on_start: Mutex<Vec<(u64, Hook)>>,
    on_close: Mutex<Option<Hook>>,
    close_takes: Mutex<Duration>,
}

fn ok() -> ApiResult {
    ApiResult {
        is_successful: true,
        error_message: String::new(),
        raw_response: "ok".into(),
    }
}
fn busy() -> ApiResult {
    ApiResult {
        is_successful: false,
        error_message: BUSY.into(),
        raw_response: String::new(),
    }
}

impl Fake {
    fn new(results: Vec<ApiResult>) -> Arc<Self> {
        Arc::new(Self {
            results: Mutex::new(results.into()),
            ..Default::default()
        })
    }
    fn active(&self) -> Option<Value> {
        self.stamps.lock().unwrap().last().cloned().flatten()
    }
    fn starts(&self) -> u64 {
        self.start_calls.load(Ordering::SeqCst)
    }
    fn sent(&self) -> Vec<Value> {
        self.sent.lock().unwrap().clone()
    }
    fn bump_local(&self) {
        self.local.fetch_add(1, Ordering::SeqCst);
    }
}

impl Port for Fake {
    fn start_session(&self, _mode: &str) -> impl Future<Output = ApiResult> + Send {
        let n = self.start_calls.fetch_add(1, Ordering::SeqCst) + 1;
        self.job_seen_in_start.lock().unwrap().push(self.active());
        for (at, hook) in self.on_start.lock().unwrap().iter() {
            if *at == n {
                hook(self);
            }
        }
        let result = self
            .results
            .lock()
            .unwrap()
            .pop_front()
            .unwrap_or_else(busy);
        async move { result }
    }
    fn close_display(&self) -> impl Future<Output = ()> + Send {
        if let Some(hook) = self.on_close.lock().unwrap().as_ref() {
            hook(self);
        }
        let takes = *self.close_takes.lock().unwrap();
        async move { tokio::time::sleep(takes).await }
    }
    fn send(&self, msg: Value) {
        self.sent.lock().unwrap().push(msg);
    }
    fn update_display(&self, patch: Value) {
        self.displays.lock().unwrap().push(patch);
    }
    fn open_display(&self) {
        self.opened.fetch_add(1, Ordering::SeqCst);
    }
    fn set_active_job_id(&self, job_id: Option<Value>) {
        self.stamps.lock().unwrap().push(job_id);
    }
    fn local_session_generation(&self) -> u64 {
        self.local.load(Ordering::SeqCst)
    }
    fn connection_generation(&self) -> u64 {
        self.connection.load(Ordering::SeqCst)
    }
}

fn handler(fake: &Arc<Fake>) -> CommandHandler<Fake> {
    CommandHandler::new(
        fake.clone(),
        Duration::from_millis(2_000),
        Duration::from_millis(4_000),
    )
}

fn start(job: &str) -> Value {
    json!({"type": "command", "action": "start_session", "jobId": job})
}

fn ack(job: &str, ok: bool, msg: &str) -> Value {
    json!({"type": "ack", "jobId": job, "ok": ok, "errorMessage": msg})
}

async fn run(h: &CommandHandler<Fake>, msg: Value) {
    h.handle(&msg).expect("a command is consumed").await
}

#[tokio::test(start_paused = true)]
async fn keeps_the_job_stamped_through_busy_responses_and_a_later_success() {
    let fake = Fake::new(vec![busy(), busy(), ok()]);
    run(&handler(&fake), start("job-1")).await;
    assert_eq!(fake.starts(), 3);
    assert_eq!(fake.active(), Some(json!("job-1")));
    assert_eq!(fake.sent(), vec![ack("job-1", true, "")]);
    assert_eq!(
        *fake.displays.lock().unwrap(),
        vec![json!({"phase": "busy", "endsAt": null})]
    );
}

#[tokio::test(start_paused = true)]
async fn a_never_ready_booth_ends_at_the_retry_deadline_with_its_own_message() {
    let fake = Fake::new(vec![busy(); 6]);
    let t0 = tokio::time::Instant::now();
    run(&handler(&fake), start("job-10")).await;
    // 4000 ms total, 2000 ms poll: three attempts, two sleeps.
    assert_eq!(fake.starts(), 3);
    assert_eq!(t0.elapsed(), Duration::from_millis(4_000));
    assert_eq!(fake.active(), None);
    assert_eq!(fake.sent(), vec![ack("job-10", false, BUSY)]);
}

#[tokio::test(start_paused = true)]
async fn aborts_when_a_walk_up_guest_starts_locally_during_the_wait() {
    let fake = Fake::new(vec![busy(), busy()]);
    let f = fake.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1_000)).await;
        f.bump_local();
    });
    run(&handler(&fake), start("job-3")).await;
    assert_eq!(fake.starts(), 1);
    assert_eq!(fake.active(), None);
    assert_eq!(fake.sent(), vec![ack("job-3", false, NAK_LOCAL_SESSION)]);
}

#[tokio::test(start_paused = true)]
async fn a_session_start_inside_the_first_busy_call_cancels_without_sleeping() {
    let fake = Fake::new(vec![busy(), busy(), busy()]);
    fake.on_start
        .lock()
        .unwrap()
        .push((1, Box::new(|f: &Fake| f.bump_local())));
    let t0 = tokio::time::Instant::now();
    run(&handler(&fake), start("job-7")).await;
    assert_eq!(fake.starts(), 1);
    assert_eq!(t0.elapsed(), Duration::ZERO);
    assert_eq!(fake.sent(), vec![ack("job-7", false, NAK_LOCAL_SESSION)]);
}

#[tokio::test(start_paused = true)]
async fn a_session_start_during_close_display_means_the_booth_is_never_called() {
    let fake = Fake::new(vec![busy()]);
    *fake.on_close.lock().unwrap() = Some(Box::new(|f: &Fake| f.bump_local()));
    *fake.close_takes.lock().unwrap() = Duration::from_millis(50);
    run(&handler(&fake), start("job-8")).await;
    assert_eq!(fake.starts(), 0);
    assert_eq!(
        *fake.stamps.lock().unwrap(),
        vec![Some(json!("job-8")), None]
    );
    assert_eq!(fake.sent(), vec![ack("job-8", false, NAK_LOCAL_SESSION)]);
}

#[tokio::test(start_paused = true)]
async fn a_session_start_before_the_command_arrived_does_not_cancel_it() {
    let fake = Fake::new(vec![busy(), ok()]);
    fake.bump_local();
    run(&handler(&fake), start("job-9")).await;
    assert_eq!(fake.starts(), 2);
    assert_eq!(fake.sent(), vec![ack("job-9", true, "")]);
}

#[tokio::test(start_paused = true)]
async fn the_generation_is_re_snapshotted_per_command() {
    let fake = Fake::new(vec![ok()]);
    *fake.on_close.lock().unwrap() = Some(Box::new(|f: &Fake| f.bump_local()));
    let h = handler(&fake);
    run(&h, start("job-9b")).await;
    assert_eq!(fake.starts(), 0);
    *fake.on_close.lock().unwrap() = None;
    run(&h, start("job-9b")).await;
    assert_eq!(fake.starts(), 1);
    assert_eq!(fake.sent().last().unwrap(), &ack("job-9b", true, ""));
}

#[tokio::test(start_paused = true)]
async fn dslrbooths_own_session_start_during_a_successful_call_is_not_a_cancel() {
    let fake = Fake::new(vec![ok()]);
    fake.on_start
        .lock()
        .unwrap()
        .push((1, Box::new(|f: &Fake| f.bump_local())));
    run(&handler(&fake), start("job-9c")).await;
    assert_eq!(fake.sent(), vec![ack("job-9c", true, "")]);
    assert_eq!(fake.active(), Some(json!("job-9c")));
}

#[tokio::test(start_paused = true)]
async fn the_job_id_is_stamped_before_the_booth_is_called_and_cleared_on_failure() {
    let fake = Fake::new(vec![ApiResult {
        is_successful: false,
        error_message: "Connection failed: refused".into(),
        raw_response: String::new(),
    }]);
    run(&handler(&fake), start("job-x")).await;
    assert_eq!(
        *fake.job_seen_in_start.lock().unwrap(),
        vec![Some(json!("job-x"))]
    );
    assert_eq!(
        *fake.stamps.lock().unwrap(),
        vec![Some(json!("job-x")), None]
    );
    assert!(fake.displays.lock().unwrap().is_empty());
    assert_eq!(
        fake.sent(),
        vec![ack("job-x", false, "Connection failed: refused")]
    );
}

#[tokio::test(start_paused = true)]
async fn naks_a_second_start_session_while_the_first_is_in_flight() {
    let fake = Fake::new(vec![ok()]);
    *fake.close_takes.lock().unwrap() = Duration::from_millis(10);
    let h = handler(&fake);
    let first = h.handle(&start("job-A")).unwrap();
    h.handle(&start("job-B")).unwrap().await;
    first.await;
    assert_eq!(
        fake.sent(),
        vec![ack("job-B", false, NAK_BUSY), ack("job-A", true, "")]
    );
    assert_eq!(fake.starts(), 1);
    assert_eq!(*fake.stamps.lock().unwrap(), vec![Some(json!("job-A"))]);
}

#[tokio::test(start_paused = true)]
async fn releases_the_guard_once_the_command_finishes() {
    let fake = Fake::new(vec![ok(), ok()]);
    let h = handler(&fake);
    run(&h, start("job-A")).await;
    run(&h, start("job-C")).await;
    assert_eq!(fake.starts(), 2);
    assert_eq!(fake.active(), Some(json!("job-C")));
}

#[tokio::test(start_paused = true)]
async fn stops_polling_after_a_drop_and_reconnect_during_the_wait() {
    let fake = Fake::new(vec![busy(); 3]);
    let f = fake.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(500)).await;
        f.connection.fetch_add(2, Ordering::SeqCst);
    });
    run(&handler(&fake), start("job-R")).await;
    assert_eq!(fake.starts(), 1);
    assert_eq!(fake.active(), None);
    assert_eq!(fake.sent(), vec![ack("job-R", false, NAK_INACTIVE)]);
}

#[tokio::test(start_paused = true)]
async fn does_not_call_the_booth_when_the_connection_changed_before_the_first_attempt() {
    let fake = Fake::new(vec![busy()]);
    *fake.on_close.lock().unwrap() = Some(Box::new(|f: &Fake| {
        f.connection.fetch_add(2, Ordering::SeqCst);
    }));
    run(&handler(&fake), start("job-P")).await;
    assert_eq!(fake.starts(), 0);
    assert_eq!(fake.sent(), vec![ack("job-P", false, NAK_INACTIVE)]);
}

#[tokio::test(start_paused = true)]
async fn an_unknown_action_is_nakked_by_name_and_nothing_reaches_the_booth() {
    let fake = Fake::new(vec![]);
    let h = handler(&fake);
    run(
        &h,
        json!({"type": "command", "action": "reboot", "jobId": "j"}),
    )
    .await;
    run(&h, json!({"type": "command"})).await;
    assert_eq!(fake.starts(), 0);
    assert_eq!(
        fake.sent(),
        vec![
            ack("j", false, "Unknown action: reboot"),
            json!({"type": "ack", "ok": false, "errorMessage": "Unknown action: undefined"}),
        ]
    );
}

#[tokio::test]
async fn non_command_messages_are_not_consumed() {
    let fake = Fake::new(vec![]);
    assert!(handler(&fake).handle(&json!({"type": "config"})).is_none());
}

// ---- service messages --------------------------------------------------------

fn live() -> LiveConfig {
    let config = parse_config_values(&ConfigValues {
        extension_service_ws_url: Some("ws://a".into()),
        extension_service_ws_token: Some("t".into()),
        dslr_booth_password: Some("p".into()),
        ..Default::default()
    })
    .unwrap();
    LiveConfig::new(&config, LiveHooks::default())
}

#[test]
fn answers_reload_config_with_exactly_one_bare_config_request() {
    let fake = Fake::new(vec![]);
    assert!(handle_service_message(
        &json!({"type": "reload_config", "data": {"x": 1}}),
        &live(),
        fake.as_ref()
    ));
    assert_eq!(fake.sent(), vec![json!({"type": "config_request"})]);
}

#[test]
fn applies_a_config_message_without_answering_and_tolerates_no_data() {
    let fake = Fake::new(vec![]);
    let live = live();
    assert!(handle_service_message(
        &json!({"type": "config", "data": {"dslrBoothApiPort": 1600, "triggerServerPort": 1}}),
        &live,
        fake.as_ref()
    ));
    assert!(handle_service_message(
        &json!({"type": "config"}),
        &live,
        fake.as_ref()
    ));
    assert_eq!(live.dslr_booth_api_port(), 1600);
    assert!(fake.sent().is_empty());
}

#[test]
fn leaves_the_command_message_for_the_command_handler() {
    let fake = Fake::new(vec![]);
    assert!(!handle_service_message(&start("j"), &live(), fake.as_ref()));
}

#[test]
fn an_announcement_updates_the_display_and_auto_open_is_read_live() {
    let fake = Fake::new(vec![]);
    let live = live();
    let announce = json!({"type": "announcement", "data": {"guestName": "Lan", "endsAt": 123, "queueLength": 2, "upNext": [{"jobId": "a", "name": "B", "position": 1}]}});
    handle_service_message(&announce, &live, fake.as_ref());
    assert_eq!(
        fake.displays.lock().unwrap()[0],
        json!({"phase": "announcing", "guestName": "Lan", "endsAt": 123, "queueLength": 2, "upNext": [{"jobId": "a", "name": "B", "position": 1}]})
    );
    assert_eq!(fake.opened.load(Ordering::SeqCst), 1);
    live.apply(&json!({"autoOpenDisplay": false}));
    handle_service_message(&json!({"type": "announcement"}), &live, fake.as_ref());
    assert_eq!(fake.opened.load(Ordering::SeqCst), 1);
    assert_eq!(
        fake.displays.lock().unwrap()[1],
        json!({"phase": "announcing", "guestName": "Khách tiếp theo", "endsAt": null, "queueLength": 0, "upNext": []})
    );
}
