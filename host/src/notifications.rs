//! `org.freedesktop.Notifications`, called directly to control every hint.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use anyhow::Result;
use zbus::MatchRule;
use zbus::blocking::{Connection, MessageIterator};
use zbus::message::Type;
use zbus::zvariant::Value;

use crate::messages::Request;

const NAME: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";
const TIMEOUT_MS: i32 = 20_000;

#[derive(Clone)]
pub struct Notifier {
    connection: Connection,
    shown: Arc<Mutex<Vec<u32>>>,
}

impl Notifier {
    pub fn connect() -> Result<Self> {
        Ok(Self {
            connection: Connection::session()?,
            shown: Arc::default(),
        })
    }

    /// Shows the request and waits for a button; `None` if it just closes.
    pub fn ask(&self, request: &Request) -> Result<Option<String>> {
        // Subscribed before showing it, so a quick click is not lost.
        let rule = MatchRule::builder()
            .msg_type(Type::Signal)
            .sender(NAME)?
            .interface(NAME)?
            .path(PATH)?
            .build();
        let signals = MessageIterator::for_match_rule(rule, &self.connection, None)?;

        let id = self.show(request)?;
        self.shown().push(id);
        let key = wait(signals, id);
        self.shown().retain(|shown| *shown != id);
        // A button does not always dismiss it.
        if matches!(key, Ok(Some(_))) {
            self.close(id);
        }
        key
    }

    pub fn close_all(&self) {
        let shown = std::mem::take(&mut *self.shown());
        for id in shown {
            self.close(id);
        }
    }

    fn show(&self, request: &Request) -> Result<u32> {
        let actions: Vec<&str> = request
            .choices
            .iter()
            .flat_map(|choice| [choice.key.as_str(), choice.label.as_str()])
            .collect();
        let hints = HashMap::from([
            ("desktop-entry", Value::from("org.kryptopass.desktop")),
            // Asks the server not to keep the site or the account in its history.
            ("transient", Value::from(true)),
            // It answers something the user has just done.
            ("x-kde-user-action-feedback", Value::from(true)),
        ]);
        let reply = self.connection.call_method(
            Some(NAME),
            PATH,
            Some(NAME),
            "Notify",
            &(
                "KryptoPass",
                0_u32,
                "org.kryptopass.desktop",
                request.title.as_str(),
                request.body.as_str(),
                actions,
                hints,
                TIMEOUT_MS,
            ),
        )?;
        Ok(reply.body().deserialize()?)
    }

    fn close(&self, id: u32) {
        // Already gone is fine.
        let _ =
            self.connection
                .call_method(Some(NAME), PATH, Some(NAME), "CloseNotification", &(id,));
    }

    fn shown(&self) -> MutexGuard<'_, Vec<u32>> {
        self.shown.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn wait(signals: MessageIterator, id: u32) -> Result<Option<String>> {
    for message in signals {
        let message = message?;
        let header = message.header();
        match header.member().map(|member| member.as_str()) {
            Some("ActionInvoked") => {
                let (closed, key): (u32, String) = message.body().deserialize()?;
                if closed == id {
                    return Ok(Some(key));
                }
            }
            Some("NotificationClosed") => {
                let (closed, _reason): (u32, u32) = message.body().deserialize()?;
                if closed == id {
                    return Ok(None);
                }
            }
            _ => {}
        }
    }
    Ok(None)
}
