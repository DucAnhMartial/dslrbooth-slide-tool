//! Platform-independent core of the dslrBooth Agent: a dumb relay between the
//! Extension Service (WebSocket) and the dslrBooth Local API on this PC.
//! All business logic lives on the server (mirror-request/).

pub mod agent;
pub mod commands;
pub mod config;
pub mod config_store;
pub mod desktop;
pub mod display;
pub mod dslrbooth;
pub mod live_config;
pub mod log_tail;
pub mod logging;
pub mod messages;
pub mod outbox;
pub mod reachability;
pub mod trigger;
pub mod ws;
