//! Prototype host: shows a Plasma notification and says which button was
//! pressed. It never sees a value; choosing will move into KryptoPass.

mod messages;
mod notifications;

use std::io;

use anyhow::Result;

use crate::messages::Reply;
use crate::notifications::Notifier;

fn main() -> Result<()> {
    let notifier = Notifier::connect()?;
    let mut input = io::stdin().lock();
    while let Some(request) = messages::read(&mut input)? {
        let notifier = notifier.clone();
        std::thread::spawn(move || {
            let key = notifier.ask(&request).unwrap_or_else(|error| {
                eprintln!("notification failed: {error:#}");
                None
            });
            let reply = Reply {
                id: request.id,
                key,
            };
            if let Err(error) = messages::write(&mut io::stdout().lock(), &reply) {
                eprintln!("reply failed: {error:#}");
            }
        });
    }
    // The browser closed the pipe: leave nothing on screen.
    notifier.close_all();
    Ok(())
}
