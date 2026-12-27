//! Calls to `org.kryptopass.Vault`: `Fill`, KryptoPass's side of a login, and
//! `Save`, for the ones the user types; and `NewPassword`, for the ones it makes.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::os::fd::OwnedFd;
use std::os::unix::net::UnixStream;
use std::time::Duration;

use serde_json::value::RawValue;
use zbus::blocking::Connection;
use zbus::zvariant::{DynamicType, OwnedFd as BusFd, Value};
use zeroize::Zeroizing;

use crate::messages::{Failure, Offer, PageRules, Place, Wanted};

const NAME: &str = "org.kryptopass.Vault";
const PATH: &str = "/org/kryptopass/Vault";
const FILL: &str = "org.kryptopass.Vault.Fill";
const NEW_PASSWORD: &str = "org.kryptopass.Vault.NewPassword";
const SAVE: &str = "org.kryptopass.Vault.Save";
const MAX_VALUES_BYTES: u64 = 256 * 1024;

/// JSON object with the values, wiped when dropped.
pub struct Values(Zeroizing<Vec<u8>>);

impl Values {
    pub fn json(&self) -> Result<&RawValue, Failure> {
        serde_json::from_slice(&self.0).map_err(|_| Failure::Unavailable)
    }
}

#[derive(Clone)]
pub struct Vault {
    connection: Connection,
}

impl Vault {
    pub fn connect() -> zbus::Result<Self> {
        // No time limit of its own: unlocking and choosing take as long as the
        // user needs, and KryptoPass sets the limits.
        Connection::session().map(|connection| Self { connection })
    }

    pub fn start(
        &self,
        origin: &str,
        fields: &[String],
        gesture: &str,
        place: Option<&Place>,
        shown: Option<&str>,
    ) -> Result<(String, Values), Failure> {
        let body = (origin, fields, gesture, hints(place, shown));
        begun(&self.call(FILL, "Start", &body)?)
    }

    pub fn propose(
        &self,
        origin: &str,
        operation: &str,
        page: &PageRules,
        user: Option<Wanted>,
        place: Option<&Place>,
        shown: Option<&str>,
    ) -> Result<(String, Values), Failure> {
        let body = (
            origin,
            operation,
            asked(page),
            wanted(user, hints(place, shown)),
        );
        begun(&self.call(NEW_PASSWORD, "Propose", &body)?)
    }

    pub fn adjust(
        &self,
        ticket: &str,
        origin: &str,
        reason: &str,
        page: &PageRules,
        user: Option<Wanted>,
        place: Option<&Place>,
    ) -> Result<Values, Failure> {
        let body = (
            ticket,
            origin,
            reason,
            asked(page),
            wanted(user, hints(place, None)),
        );
        let reply = self.call(NEW_PASSWORD, "Adjust", &body)?;
        let values: BusFd = reply
            .body()
            .deserialize()
            .map_err(|error| failure(&error))?;
        read(values)
    }

    pub fn resume(
        &self,
        ticket: &str,
        origin: &str,
        fields: &[String],
        shown: Option<&str>,
    ) -> Result<Values, Failure> {
        let reply = self.call(
            FILL,
            "Continue",
            &(ticket, origin, fields, shown.unwrap_or_default()),
        )?;
        let values: BusFd = reply
            .body()
            .deserialize()
            .map_err(|error| failure(&error))?;
        read(values)
    }

    pub fn notice(&self, reason: &str) -> Result<(), Failure> {
        self.call(FILL, "Notice", &(reason,)).map(|_| ())
    }

    pub fn cancel(&self) -> Result<(), Failure> {
        self.call(FILL, "Cancel", &()).map(|_| ())
    }

    /// The password goes apart, so it never travels through the bus.
    pub fn offer(&self, offer: &Offer) -> Result<(), Failure> {
        let (mut writer, reader) = UnixStream::pair().map_err(|_| Failure::Unavailable)?;
        writer
            .set_write_timeout(Some(Duration::from_secs(5)))
            .and_then(|()| writer.write_all(offer.password.as_bytes()))
            .map_err(|_| Failure::Unavailable)?;
        drop(writer);
        let reader = BusFd::from(OwnedFd::from(reader));
        self.call(SAVE, "Offer", &(&offer.origin, &offer.username, reader))
            .map(|_| ())
    }

    pub fn withdraw(&self) -> Result<(), Failure> {
        self.call(SAVE, "Withdraw", &()).map(|_| ())
    }

    fn call<B>(&self, interface: &str, method: &str, body: &B) -> Result<zbus::Message, Failure>
    where
        B: serde::Serialize + DynamicType,
    {
        self.connection
            .call_method(Some(NAME), PATH, Some(interface), method, body)
            .map_err(|error| failure(&error))
    }
}

fn hints<'a>(place: Option<&Place>, shown: Option<&'a str>) -> HashMap<&'static str, Value<'a>> {
    let mut hints: HashMap<&str, Value> = HashMap::new();
    if let Some(place) = place {
        hints.extend([
            ("x", place.x.into()),
            ("y", place.y.into()),
            ("width", place.width.into()),
            ("height", place.height.into()),
            ("viewWidth", place.view_width.into()),
            ("viewHeight", place.view_height.into()),
        ]);
    }
    if let Some(user) = shown {
        hints.insert("user", user.into());
    }
    hints
}

fn wanted<'a>(
    user: Option<Wanted>,
    mut hints: HashMap<&'static str, Value<'a>>,
) -> HashMap<&'static str, Value<'a>> {
    if let Some(user) = user {
        hints.insert("wanted", user.name().into());
    }
    hints
}

fn asked(page: &PageRules) -> HashMap<&'static str, Value<'_>> {
    HashMap::from([
        ("rules", page.rules.as_str().into()),
        ("excluded", page.excluded.as_str().into()),
    ])
}

/// A ticket and its first values.
fn begun(reply: &zbus::Message) -> Result<(String, Values), Failure> {
    let (ticket, values): (String, BusFd) = reply
        .body()
        .deserialize()
        .map_err(|error| failure(&error))?;
    Ok((ticket, read(values)?))
}

fn read(values: BusFd) -> Result<Values, Failure> {
    // Leave room for the overflow check without reallocating a secret buffer.
    let mut json = Zeroizing::new(Vec::with_capacity(MAX_VALUES_BYTES as usize + 2));
    File::from(OwnedFd::from(values))
        .take(MAX_VALUES_BYTES + 1)
        .read_to_end(&mut json)
        .map_err(|_| Failure::Unavailable)?;
    if json.len() as u64 > MAX_VALUES_BYTES {
        return Err(Failure::Unavailable);
    }
    Ok(Values(json))
}

fn failure(error: &zbus::Error) -> Failure {
    let zbus::Error::MethodError(name, detail, _) = error else {
        return Failure::Unavailable;
    };
    let detail = detail.as_deref().unwrap_or_default();
    match (name.as_str(), detail) {
        ("org.kryptopass.Error.Denied", "cancelled") => Failure::Cancelled,
        ("org.kryptopass.Error.Denied", _) => Failure::Denied,
        ("org.kryptopass.Error.NotFound", "accounts") => Failure::NoAccounts,
        ("org.kryptopass.Error.NotFound" | "org.kryptopass.Error.Locked", _) => Failure::Expired,
        ("org.kryptopass.Error.InvalidArgument", _) => Failure::Invalid,
        _ => Failure::Unavailable,
    }
}
