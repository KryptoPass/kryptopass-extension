//! Native messaging framing: a native-endian `u32` length, then JSON.

use std::io::{ErrorKind, Read, Write};

use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

const MAX_BYTES: usize = 64 * 1024;

#[derive(Deserialize)]
pub struct Request {
    pub id: u32,
    pub title: String,
    pub body: String,
    pub choices: Vec<Choice>,
}

#[derive(Deserialize)]
pub struct Choice {
    pub key: String,
    pub label: String,
}

#[derive(Serialize)]
pub struct Reply {
    pub id: u32,
    pub key: Option<String>,
}

/// The next request, or `None` once the browser closes the pipe.
pub fn read(input: &mut impl Read) -> Result<Option<Request>> {
    let mut length = [0; 4];
    match input.read_exact(&mut length) {
        Err(error) if error.kind() == ErrorKind::UnexpectedEof => return Ok(None),
        result => result?,
    }
    let length = u32::from_ne_bytes(length) as usize;
    ensure!(length <= MAX_BYTES, "message of {length} bytes");
    let mut body = vec![0; length];
    input.read_exact(&mut body)?;
    Ok(Some(serde_json::from_slice(&body)?))
}

pub fn write(output: &mut impl Write, reply: &Reply) -> Result<()> {
    let body = serde_json::to_vec(reply)?;
    output.write_all(&u32::try_from(body.len())?.to_ne_bytes())?;
    output.write_all(&body)?;
    output.flush()?;
    Ok(())
}
