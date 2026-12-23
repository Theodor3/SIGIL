use std::hint::black_box;
use std::io::{self, BufRead};
use std::time::Instant;
// Input domain: i64 clocks; price is i64 or null. No rounding or clock conversion.
fn prior(rows: &[(i64, i64, Option<i64>)], event: i64) -> Result<Option<i64>, ()> {
    let mut rank = None;
    let mut value = None;
    let mut conflict = false;
    for &(close, received, price) in rows {
        if received >= event {
            continue;
        }
        if close > received {
            return Err(());
        }
        let r = (close, received);
        if rank.is_none() || Some(r) > rank {
            rank = Some(r);
            value = price;
            conflict = false;
        } else if Some(r) == rank && price != value {
            conflict = true;
        }
    }
    if rank.is_none() {
        return Ok(None);
    }
    if conflict || value.is_none() || value.unwrap() <= 0 {
        return Err(());
    }
    Ok(value)
}
fn main() {
    if std::env::args().any(|s| s == "--bench") {
        let rows: Vec<_> = (0..100)
            .map(|i| (i * 10, i * 10 + 1, Some(100 + i)))
            .collect();
        let start = Instant::now();
        let mut checksum = 0i64;
        for i in 0..100000 {
            checksum += prior(black_box(&rows), black_box(500 + i % 500))
                .unwrap()
                .unwrap();
        }
        println!("{} {}", start.elapsed().as_nanos(), checksum);
        return;
    }
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let (event, data) = line.split_once('|').unwrap();
        let rows: Vec<_> = data
            .split(';')
            .filter(|s| !s.is_empty())
            .map(|s| {
                let f: Vec<_> = s.split(',').collect();
                (
                    f[0].parse().unwrap(),
                    f[1].parse().unwrap(),
                    if f[2] == "null" {
                        None
                    } else {
                        Some(f[2].parse().unwrap())
                    },
                )
            })
            .collect();
        match prior(&rows, event.parse().unwrap()) {
            Ok(Some(v)) => println!("{}", v),
            Ok(None) => println!("none"),
            Err(()) => println!("error"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::prior;
    #[test]
    fn cutoff_is_exclusive_and_future_invalid_records_are_ignored() {
        assert_eq!(prior(&[(5, 5, Some(99)), (9, 8, None)], 5), Ok(None));
        assert_eq!(prior(&[(5, 5, Some(99)), (9, 8, None)], 6), Ok(Some(99)));
        assert_eq!(prior(&[(5, 5, Some(99)), (9, 8, None)], 10), Err(()));
    }
    #[test]
    fn late_old_correction_does_not_win() {
        assert_eq!(
            prior(&[(10, 11, Some(4)), (9, 12, Some(8))], 13),
            Ok(Some(4))
        );
    }
    #[test]
    fn conflicting_winning_revision_is_invalid() {
        assert_eq!(prior(&[(8, 8, Some(2)), (8, 8, Some(3))], 10), Err(()));
        assert_eq!(
            prior(&[(8, 8, Some(2)), (8, 8, Some(3)), (8, 9, Some(5))], 10),
            Ok(Some(5))
        );
    }
    #[test]
    fn null_and_bad_prices_are_distinct_from_no_history() {
        assert_eq!(prior(&[], 10), Ok(None));
        for p in [None, Some(0), Some(-1)] {
            assert_eq!(prior(&[(8, 9, p)], 10), Err(()));
        }
    }
}
