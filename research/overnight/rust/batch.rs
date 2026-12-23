//! Synthetic fixture worker only. Four words per message: op, source clock,
//! receipt clock, price. Inputs are monotonically receipt-ordered per symbol.
use std::{
    io::{self, Read, Write},
    time::Instant,
};
fn main() {
    let mut bytes = Vec::new();
    io::stdin().read_to_end(&mut bytes).unwrap();
    assert_eq!(bytes.len() % 16, 0);
    let start = Instant::now();
    let mut answer = Vec::with_capacity(bytes.len() / 8);
    let mut rank = (-1, -1);
    let mut value = 0;
    for record in bytes.chunks_exact(16) {
        let word = |i: usize| i32::from_le_bytes(record[i * 4..i * 4 + 4].try_into().unwrap());
        let (op, close, received, price) = (word(0), word(1), word(2), word(3));
        match op {
            0 => {
                rank = (-1, -1);
                value = 0;
            }
            1 => {
                assert!(close <= received);
                if (close, received) > rank {
                    rank = (close, received);
                    value = if price <= 0 { -1 } else { price };
                } else if (close, received) == rank && value != price {
                    value = -1;
                }
            }
            2 => answer.extend_from_slice(&i32::to_le_bytes(value)),
            _ => panic!("unknown fixture message"),
        }
    }
    eprintln!("{}", start.elapsed().as_nanos());
    io::stdout().write_all(&answer).unwrap();
}
