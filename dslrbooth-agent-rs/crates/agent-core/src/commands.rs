//! The `command` branch: the only place the Agent calls the dslrBooth Local API
//! (port of `src/commands.ts`).
//!
//! The NAK strings below are read by `QueueService.onAgentAck` on the server;
//! keep them byte-identical (pinned by tests/contract.rs).

pub const NAK_BUSY: &str = "busy: a start_session is already in progress";
pub const NAK_LOCAL_SESSION: &str = "a local session started while waiting for the start screen";
pub const NAK_INACTIVE: &str = "agent stopped or disconnected while waiting for the start screen";
/// dslrBooth's own "not ready" answer, matched case-insensitively.
pub const NOT_READY_MARKER: &str = "not on the start screen";
