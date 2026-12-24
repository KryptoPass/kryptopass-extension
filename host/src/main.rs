//! Translates between the browser extension (native messaging) and KryptoPass
//! (D-Bus). It decides nothing and keeps nothing: KryptoPass finds the
//! account, asks the user and sets the limits.

mod messages;
mod vault;

use std::io;

use anyhow::Result;

use crate::messages::{Answer, Ask, Failure, Reply, Request};
use crate::vault::Vault;

const MAX_IN_FLIGHT: usize = 16;

fn main() -> Result<()> {
    let vault = Vault::connect()?;
    let mut input = io::stdin().lock();
    let mut workers = Vec::<std::thread::JoinHandle<()>>::new();
    while let Some(message) = messages::read(&mut input)? {
        let Ok(request) = serde_json::from_slice::<Request>(&message) else {
            // Without an id there is nobody to answer.
            if let Ok(Unreadable { id }) = serde_json::from_slice(&message) {
                send(id, failed(Failure::Invalid));
            }
            continue;
        };
        if !request.valid() {
            send(request.id, failed(Failure::Invalid));
            continue;
        }
        workers.retain(|worker| !worker.is_finished());
        if workers.len() >= MAX_IN_FLIGHT {
            send(request.id, failed(Failure::Unavailable));
            continue;
        }
        let vault = vault.clone();
        // A question can wait for minutes; the next request must not.
        workers.push(std::thread::Builder::new().spawn(move || answer(&vault, request))?);
    }
    Ok(())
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
        Ask::Notice { reason } => vault.notice(&reason).map(|()| None),
        Ask::Cancel => vault.cancel().map(|()| None),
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
