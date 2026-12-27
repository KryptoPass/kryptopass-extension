//! Translates between the browser extension (native messaging) and KryptoPass
//! (D-Bus). It decides nothing and keeps nothing: KryptoPass finds the
//! account, asks the user, saves what they accept and sets the limits.

mod messages;
mod vault;

use std::io;

use anyhow::Result;

use crate::messages::{Answer, Ask, Failure, Offer, Reply, Request};
use crate::vault::Vault;

const MAX_IN_FLIGHT: usize = 16;

fn main() -> Result<()> {
    let vault = Vault::connect()?;
    let mut input = io::stdin().lock();
    let mut workers = Vec::<std::thread::JoinHandle<()>>::new();
    while let Some(message) = messages::read(&mut input)? {
        let Some(work) = Work::read(&message) else {
            // Without an id there is nobody to answer.
            if let Ok(Unreadable { id }) = serde_json::from_slice(&message) {
                send(id, failed(Failure::Invalid));
            }
            continue;
        };
        if !work.valid() {
            send(work.id(), failed(Failure::Invalid));
            continue;
        }
        workers.retain(|worker| !worker.is_finished());
        if workers.len() >= MAX_IN_FLIGHT {
            send(work.id(), failed(Failure::Unavailable));
            continue;
        }
        let vault = vault.clone();
        // A question can wait for minutes; the next request must not.
        workers.push(std::thread::Builder::new().spawn(move || match work {
            Work::Request(request) => answer(&vault, request),
            Work::Offer(offer) => send(offer.id, done(vault.offer(&offer))),
        })?);
    }
    Ok(())
}

enum Work {
    Request(Request),
    Offer(Offer),
}

impl Work {
    fn read(message: &[u8]) -> Option<Self> {
        #[derive(serde::Deserialize)]
        struct Kind {
            #[serde(rename = "type")]
            kind: String,
        }
        let Kind { kind } = serde_json::from_slice(message).ok()?;
        if kind == "offer" {
            serde_json::from_slice(message).ok().map(Self::Offer)
        } else {
            serde_json::from_slice(message).ok().map(Self::Request)
        }
    }

    fn id(&self) -> u32 {
        match self {
            Self::Request(request) => request.id,
            Self::Offer(offer) => offer.id,
        }
    }

    fn valid(&self) -> bool {
        match self {
            Self::Request(request) => request.valid(),
            Self::Offer(offer) => offer.valid(),
        }
    }
}

#[derive(serde::Deserialize)]
struct Unreadable {
    id: u32,
}

fn answer(vault: &Vault, Request { id, ask }: Request) {
    let result = match ask {
        Ask::Start {
            origin,
            fields,
            gesture,
            place,
            shown,
        } => vault
            .start(&origin, &fields, &gesture, place.as_ref(), shown.as_deref())
            .map(Some),
        Ask::Continue {
            ticket,
            origin,
            fields,
            shown,
        } => vault
            .resume(&ticket, &origin, &fields, shown.as_deref())
            .map(|values| Some((ticket, values))),
        Ask::Propose {
            origin,
            operation,
            page,
            user,
            place,
            shown,
        } => vault
            .propose(
                &origin,
                &operation,
                &page,
                user,
                place.as_ref(),
                shown.as_deref(),
            )
            .map(Some),
        Ask::Adjust {
            ticket,
            origin,
            reason,
            page,
            user,
            place,
        } => vault
            .adjust(&ticket, &origin, &reason, &page, user, place.as_ref())
            .map(|values| Some((ticket, values))),
        Ask::Notice { reason } => vault.notice(&reason).map(|()| None),
        Ask::Cancel => vault.cancel().map(|()| None),
        Ask::Withdraw => vault.withdraw().map(|()| None),
    };
    match &result {
        Ok(None) => send(id, Answer::Done),
        Ok(Some((ticket, values))) => match values.json() {
            Ok(values) => send(id, Answer::Values { ticket, values }),
            Err(failure) => send(id, failed(failure)),
        },
        Err(failure) => send(id, failed(*failure)),
    }
}

fn done(result: Result<(), Failure>) -> Answer<'static> {
    result.map_or_else(failed, |()| Answer::Done)
}

fn failed(error: Failure) -> Answer<'static> {
    Answer::Error { error }
}

fn send(id: u32, answer: Answer<'_>) {
    let reply = Reply { id, answer };
    if messages::write(&mut io::stdout().lock(), &reply).is_err() {
        // A partial frame cannot be followed by a valid reply.
        std::process::exit(1);
    }
}
