//! What the extension and this host say to each other, and its framing: a
//! native-endian `u32` length, then JSON.

use std::io::{ErrorKind, Read, Write};

use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use zeroize::Zeroizing;

const MAX_BYTES: usize = 64 * 1024;

#[derive(Deserialize)]
pub struct Request {
    pub id: u32,
    #[serde(flatten)]
    pub ask: Ask,
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    deny_unknown_fields,
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Ask {
    Start {
        origin: String,
        fields: Vec<String>,
        gesture: String,
        place: Option<Place>,
        /// The user the page already shows.
        shown: Option<String>,
    },
    Continue {
        ticket: String,
        origin: String,
        fields: Vec<String>,
        shown: Option<String>,
    },
    /// A password for a new account, or to replace one.
    Propose {
        origin: String,
        operation: String,
        page: PageRules,
        user: Option<Wanted>,
        place: Option<Place>,
        shown: Option<String>,
    },
    /// Another one for what the page asks now, if the last does not do.
    Adjust {
        ticket: String,
        origin: String,
        reason: String,
        page: PageRules,
        user: Option<Wanted>,
        place: Option<Place>,
    },
    Notice {
        reason: String,
    },
    Cancel,
    Withdraw,
}

/// What the page's empty field for the user takes.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Wanted {
    Email,
    Name,
}

impl Wanted {
    pub fn name(self) -> &'static str {
        match self {
            Self::Email => "email",
            Self::Name => "name",
        }
    }
}

/// What the page asks of a password. KryptoPass checks both.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PageRules {
    pub rules: String,
    pub excluded: String,
}

impl PageRules {
    fn valid(&self) -> bool {
        self.rules.len() <= 4096 && self.excluded.len() <= 1024
    }
}

/// A login typed in a page. Read on its own, straight into buffers that are
/// wiped: [`Request`] goes through others that are not.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Offer {
    pub id: u32,
    #[serde(rename = "type")]
    _kind: OfferKind,
    pub origin: String,
    pub username: String,
    #[serde(deserialize_with = "wiped")]
    pub password: Zeroizing<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum OfferKind {
    Offer,
}

fn wiped<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Zeroizing<String>, D::Error> {
    String::deserialize(input).map(Zeroizing::new)
}

impl Offer {
    pub fn valid(&self) -> bool {
        self.id != 0
            && (1..=512).contains(&self.origin.len())
            // Empty only for a password that KryptoPass gave, which it recognizes.
            && self.username.len() <= 1024
            && (1..=16 * 1024).contains(&self.password.len())
    }
}

/// The fields inside the browser's view, in screen pixels: only a hint of where
/// to show the choice, which KryptoPass checks.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub view_width: f64,
    pub view_height: f64,
}

impl Request {
    pub fn valid(&self) -> bool {
        if self.id == 0 {
            return false;
        }
        let (origin, fields, shown) = match &self.ask {
            Ask::Cancel | Ask::Withdraw => return true,
            Ask::Notice { reason } => {
                return matches!(reason.as_str(), "noFields" | "filledFields" | "blockedPage");
            }
            Ask::Propose {
                origin,
                operation,
                page,
                user: _,
                place: _,
                shown,
            } => {
                return matches!(operation.as_str(), "create" | "change" | "reset")
                    && page.valid()
                    && (1..=512).contains(&origin.len())
                    && shown
                        .as_ref()
                        .is_none_or(|user| (1..=1024).contains(&user.len()));
            }
            Ask::Adjust {
                ticket,
                origin,
                reason,
                page,
                user: _,
                place: _,
            } => {
                return matches!(reason.as_str(), "rules" | "refused" | "emptied" | "gesture")
                    && page.valid()
                    && (1..=256).contains(&ticket.len())
                    && (1..=512).contains(&origin.len());
            }
            Ask::Start {
                origin,
                fields,
                gesture,
                place: _,
                shown,
            } => {
                if !matches!(gesture.as_str(), "login" | "change" | "guess")
                    || (gesture == "guess" && fields != &["username"])
                {
                    return false;
                }
                (origin, fields, shown)
            }
            Ask::Continue {
                origin,
                fields,
                ticket,
                shown,
            } => {
                if ticket.is_empty() || ticket.len() > 256 {
                    return false;
                }
                (origin, fields, shown)
            }
        };
        shown
            .as_ref()
            .is_none_or(|user| (1..=1024).contains(&user.len()))
            && (1..=512).contains(&origin.len())
            && (1..=3).contains(&fields.len())
            && fields.iter().enumerate().all(|(i, field)| {
                matches!(field.as_str(), "username" | "password" | "oneTimeCode")
                    && !fields[..i].contains(field)
            })
    }
}

#[derive(Serialize)]
pub struct Reply<'a> {
    pub id: u32,
    #[serde(flatten)]
    pub answer: Answer<'a>,
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Answer<'a> {
    /// `values` is the JSON KryptoPass wrote, passed on as it came.
    Values {
        ticket: &'a str,
        values: &'a RawValue,
    },
    Done,
    Error {
        error: Failure,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Failure {
    /// The user dismissed the question or did not unlock the vault.
    Cancelled,
    NoAccounts,
    /// The login is over: it needs a new gesture.
    Expired,
    Denied,
    /// KryptoPass is not there or could not answer.
    Unavailable,
    Invalid,
}

/// The next message, or `None` once the browser closes the pipe.
pub fn read(input: &mut impl Read) -> Result<Option<Zeroizing<Vec<u8>>>> {
    let mut length = [0; 4];
    match input.read_exact(&mut length) {
        Err(error) if error.kind() == ErrorKind::UnexpectedEof => return Ok(None),
        result => result?,
    }
    let length = u32::from_ne_bytes(length) as usize;
    ensure!(length <= MAX_BYTES, "message of {length} bytes");
    let mut body = Zeroizing::new(vec![0; length]);
    input.read_exact(&mut body)?;
    Ok(Some(body))
}

pub fn write(output: &mut impl Write, reply: &Reply) -> Result<()> {
    // The length goes first, so the message is built whole; wiped afterwards.
    let mut size = Counter(0);
    serde_json::to_writer(&mut size, reply)?;
    let mut body = Zeroizing::new(Vec::with_capacity(size.0));
    serde_json::to_writer(&mut *body, reply)?;
    output.write_all(&u32::try_from(body.len())?.to_ne_bytes())?;
    output.write_all(&body)?;
    output.flush()?;
    Ok(())
}

struct Counter(usize);

impl Write for Counter {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0 += bytes.len();
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
