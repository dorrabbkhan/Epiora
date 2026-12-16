//! The civil-calendar arithmetic the date/time functions share:
//! Hinnant's `days_from_civil`/`civil_from_days` (integer-only,
//! proleptic Gregorian — deterministic everywhere the engine runs)
//! and the MMWR week-start helpers `EPIWEEK` uses. No `EV` knowledge:
//! every function here is a pure integer map.

/// The .NET `DateTime` calendar range as days since 1970-01-01:
/// 0001-01-01 through 9999-12-31.
const MIN_DAY: i32 = -719_162;
const MAX_DAY: i32 = 2_932_896;
const SECONDS_PER_DAY: i64 = 86_400;
const MIN_SECS: i64 = (MIN_DAY as i64) * SECONDS_PER_DAY;
const MAX_SECS: i64 = (MAX_DAY as i64) * SECONDS_PER_DAY + SECONDS_PER_DAY - 1;

/// Days since 1970-01-01 for a valid civil date; `None` when the
/// calendar rejects it (`new DateTime(y, m, d)` throwing → null).
pub(crate) fn days_from_civil_checked(y: i32, m: u32, d: u32) -> Option<i32> {
    if !(1..=9999).contains(&y) || !(1..=12).contains(&m) || d == 0 || d > days_in_month(y, m) {
        return None;
    }
    Some(days_from_civil(y, m, d))
}

/// `days_from_civil` (Howard Hinnant's civil-calendar algorithm).
/// Reachable only with a validated .NET-range date, so the final
/// conversion cannot narrow.
fn days_from_civil(y: i32, m: u32, d: u32) -> i32 {
    let y = if m <= 2 {
        i64::from(y) - 1
    } else {
        i64::from(y)
    };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = ((m + 9) % 12) as i64;
    let doy = (153 * mp + 2) / 5 + i64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    (era * 146_097 + doe - 719_468) as i32
}

/// `civil_from_days` over a wide day counter. Epoch-second inputs are
/// at most about 1.07e14 days either side of the epoch, so every
/// intermediate stays inside `i64`.
fn civil_from_days_wide(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// `civil_from_days` — `(year, month, day)` of a day offset. Every
/// `i32` day count maps to a year inside `i32` (about ±5.9 million),
/// so the wide calculation's final conversion is exact.
pub(crate) fn civil_from_days(z: i32) -> (i32, u32, u32) {
    let (y, m, d) = civil_from_days_wide(i64::from(z));
    (y as i32, m, d)
}

/// `civil_from_days` restricted to the .NET `DateTime` range.
pub(crate) fn civil_from_days_checked(z: i32) -> Option<(i32, u32, u32)> {
    if !(MIN_DAY..=MAX_DAY).contains(&z) {
        return None;
    }
    Some(civil_from_days(z))
}

/// `(year, month, day, hour, minute, second)` of an epoch-second. The
/// wide proleptic result is exact for every `i64` input; callers that
/// expose .NET `DateTime` values use [`civil_from_secs_checked`].
pub(crate) fn civil_from_secs(secs: i64) -> (i64, u32, u32, u32, u32, u32) {
    let days = secs.div_euclid(SECONDS_PER_DAY);
    let rem = secs.rem_euclid(SECONDS_PER_DAY);
    let (y, m, d) = civil_from_days_wide(days);
    (
        y,
        m,
        d,
        (rem / 3600) as u32,
        (rem / 60 % 60) as u32,
        (rem % 60) as u32,
    )
}

/// `civil_from_secs` restricted to the .NET `DateTime` range.
pub(crate) fn civil_from_secs_checked(secs: i64) -> Option<(i32, u32, u32, u32, u32, u32)> {
    if !(MIN_SECS..=MAX_SECS).contains(&secs) {
        return None;
    }
    let (y, m, d, h, mi, s) = civil_from_secs(secs);
    match i32::try_from(y) {
        Ok(y) => Some((y, m, d, h, mi, s)),
        Err(_) => None,
    }
}

/// Epoch-seconds of a civil instant; `None` when the date is invalid.
pub(crate) fn secs_from_civil_checked(
    y: i32,
    m: u32,
    d: u32,
    h: u32,
    mi: u32,
    s: u32,
) -> Option<i64> {
    if h > 23 || mi > 59 || s > 59 {
        return None;
    }
    days_from_civil_checked(y, m, d)
        .map(|days| i64::from(days) * SECONDS_PER_DAY + (h * 3600 + mi * 60 + s) as i64)
}

/// `GetMMWRStart(year, fdw)`: the MMWR week-1 start nearest Jan 1 —
/// the first week holding ≥4 days of the new year. `fdw` is 0-based
/// (0=Sunday).
fn mmwr_start_year(y: i32, fdw: i32) -> Option<i32> {
    let jan1 = days_from_civil_checked(y, 1, 1)?;
    let fdoy = i64::from(day_of_week(jan1));
    let fdw = i64::from(fdw);
    let start = if fdoy <= fdw + 3 {
        i64::from(jan1) + fdw - fdoy
    } else {
        i64::from(jan1) + 7 - fdw - fdoy
    };
    match i32::try_from(start) {
        Ok(start) if (MIN_DAY..=MAX_DAY).contains(&start) => Some(start),
        _ => None,
    }
}

/// `GetMMWRStart(date, fdw)`: the MMWR start of the MMWR year the date
/// belongs to.
pub(crate) fn mmwr_start(days: i32, fdw: i32) -> Option<i32> {
    let (y, ..) = civil_from_days_checked(days)?;
    let prev = mmwr_start_year(y.checked_sub(1)?, fdw)?;
    let cur = mmwr_start_year(y, fdw)?;
    let next = mmwr_start_year(y.checked_add(1)?, fdw)?;
    if cur > days {
        Some(prev)
    } else if next > days {
        Some(cur)
    } else {
        Some(next)
    }
}

/// Day of week, 0=Sunday.
fn day_of_week(days: i32) -> u32 {
    // 1970-01-01 was a Thursday (4).
    (days.rem_euclid(7) + 4) as u32 % 7
}

fn days_in_month(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => {
            if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 {
                29
            } else {
                28
            }
        }
    }
}
