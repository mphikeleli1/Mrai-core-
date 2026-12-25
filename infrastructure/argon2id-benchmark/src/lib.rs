use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Algorithm, Argon2, Params, Version,
};
use serde::{Deserialize, Serialize};
use subtle::ConstantTimeEq;
use worker::{
    durable_object, DurableObject, Env, Method, Request, RequestInit, Response, Result, State,
};

const MEMORY_KIB: u32 = 65_536;
const TIME_COST: u32 = 3;
const PARALLELISM: u32 = 1;
const MAX_BODY_BYTES: usize = 4_096;

#[derive(Deserialize)]
struct BenchmarkRequest {
    operation: String,
    pin: String,
    hash: Option<String>,
}

#[derive(Serialize)]
struct BenchmarkResponse {
    operation: &'static str,
    profile: &'static str,
    elapsed_ms: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    matches: Option<bool>,
}

fn argon2id() -> Result<Argon2<'static>> {
    let params = Params::new(MEMORY_KIB, TIME_COST, PARALLELISM, None)
        .map_err(|_| worker::Error::RustError("Invalid fixed Argon2id profile".into()))?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

fn validate_pin(pin: &str) -> bool {
    pin.len() == 4 && pin.as_bytes().iter().all(u8::is_ascii_digit)
}

fn verify_fixed_profile(pin: &str, encoded: &str) -> Result<bool> {
    if encoded.len() > 512 {
        return Ok(false);
    }
    let parsed = match PasswordHash::new(encoded) {
        Ok(value) => value,
        Err(_) => return Ok(false),
    };
    if parsed.algorithm.as_str() != "argon2id"
        || parsed.version != Some(19)
        || parsed.params.get_decimal("m").ok().flatten() != Some(MEMORY_KIB)
        || parsed.params.get_decimal("t").ok().flatten() != Some(TIME_COST)
        || parsed.params.get_decimal("p").ok().flatten() != Some(PARALLELISM)
    {
        return Ok(false);
    }
    Ok(argon2id()?.verify_password(pin.as_bytes(), &parsed).is_ok())
}

fn perform(input: BenchmarkRequest) -> Result<BenchmarkResponse> {
    if !validate_pin(&input.pin) {
        return Err(worker::Error::RustError("Benchmark PIN must be exactly four digits".into()));
    }

    let started = js_sys::Date::now();
    let (hash, matches) = match input.operation.as_str() {
        "hash" => {
            let mut salt_bytes = [0u8; 16];
            getrandom::fill(&mut salt_bytes)
                .map_err(|_| worker::Error::RustError("Secure random source unavailable".into()))?;
            let salt = SaltString::encode_b64(&salt_bytes)
                .map_err(|_| worker::Error::RustError("Salt encoding failed".into()))?;
            let encoded = argon2id()?
                .hash_password(input.pin.as_bytes(), &salt)
                .map_err(|_| worker::Error::RustError("Argon2id hashing failed".into()))?
                .to_string();
            (Some(encoded), None)
        }
        "verify" => {
            let encoded = input.hash.as_deref().unwrap_or("");
            (None, Some(verify_fixed_profile(&input.pin, encoded)?))
        }
        _ => return Err(worker::Error::RustError("Unsupported benchmark operation".into())),
    };

    Ok(BenchmarkResponse {
        operation: if hash.is_some() { "hash" } else { "verify" },
        profile: "argon2id-v19-m65536-t3-p1",
        elapsed_ms: js_sys::Date::now() - started,
        hash,
        matches,
    })
}

#[durable_object]
pub struct Argon2Benchmark {
    _state: State,
}

impl DurableObject for Argon2Benchmark {
    fn new(state: State, _env: Env) -> Self {
        Self { _state: state }
    }

    async fn fetch(&self, mut req: Request) -> Result<Response> {
        if req.method() != Method::Post || req.path() != "/run" {
            return Response::error("Not found", 404);
        }
        let body = req.text().await?;
        if body.len() > MAX_BODY_BYTES {
            return Response::error("Request too large", 413);
        }
        let input: BenchmarkRequest = match serde_json::from_str(&body) {
            Ok(value) => value,
            Err(_) => return Response::error("Invalid benchmark request", 400),
        };
        match perform(input) {
            Ok(result) => Response::from_json(&result),
            Err(_) => Response::error("Benchmark operation failed", 400),
        }
    }
}

#[event(fetch, respond_with_errors)]
pub async fn main(mut req: Request, env: Env, _ctx: worker::Context) -> Result<Response> {
    if req.method() != Method::Post || req.path() != "/benchmark" {
        return Response::error("Not found", 404);
    }

    let supplied = req.headers().get("x-benchmark-token")?.unwrap_or_default();
    let expected = env.secret("BENCHMARK_TOKEN")?.to_string();
    if expected.len() < 32
        || supplied.len() != expected.len()
        || !bool::from(supplied.as_bytes().ct_eq(expected.as_bytes()))
    {
        return Response::error("Unauthorized", 401);
    }

    let body = req.text().await?;
    if body.len() > MAX_BODY_BYTES {
        return Response::error("Request too large", 413);
    }
    let input: BenchmarkRequest = match serde_json::from_str(&body) {
        Ok(value) => value,
        Err(_) => return Response::error("Invalid benchmark request", 400),
    };
    if !validate_pin(&input.pin) {
        return Response::error("Use a synthetic four-digit test PIN", 400);
    }

    let namespace = env.durable_object("ARGON2_BENCHMARK")?;
    let stub = namespace.id_from_name("isolated-argon2id-benchmark")?.get_stub()?;
    let mut init = RequestInit::new();
    init.with_method(Method::Post)
        .with_body(Some(wasm_bindgen::JsValue::from_str(&body)));
    let internal = Request::new_with_init("https://argon2-benchmark.internal/run", &init)?;
    let response = stub.fetch_with_request(internal).await?;
    let status = response.status_code();
    if status != 200 {
        return Response::error("Benchmark operation failed", 500);
    }
    let output = response.text().await?;
    let parsed: serde_json::Value = serde_json::from_str(&output)
        .map_err(|_| worker::Error::RustError("Invalid benchmark response".into()))?;
    Response::from_json(&parsed)
}
