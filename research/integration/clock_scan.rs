//! Isolated microbenchmark for an already sorted research batch.
//! Not linked into Sigil. Integer clocks use one shared time unit.
use std::{hint::black_box,time::Instant};
#[derive(Debug, Copy, Clone, PartialEq)]
struct Row {
    symbol:u32, signal:u32, unit:u8, count:u32, allowed:u32,
    start:i64, end:i64, score:f64, confidence:f64,
}
impl Row {
    fn key(&self)->(u32,u32,u8,u32){(self.symbol,self.signal,self.unit,self.count)}
    fn valid(&self,d:i64)->bool {
        self.symbol>0 && (1..=3).contains(&self.unit) && self.count>0
            && (self.allowed==0 || self.allowed==self.symbol)
            && self.start<=d && d<self.end && self.score.is_finite()
            && (0.0..=1.0).contains(&self.score) && self.confidence>0.0 && self.confidence<=1.0
    }
}
// A single decision batch is not a revision ledger. Reject every duplicate
// already visible for a key. Future duplicates cannot veto an earlier record.
fn select(rows:&[Row], d:i64)->Vec<u32> {
    let mut out=Vec::new();
    let mut at=0;
    while at<rows.len() {
        let first=at;
        let mut visible=None;
        let mut n=0;
        while at<rows.len() && rows[at].key()==rows[first].key() {
            if rows[at].start<=d {n+=1;visible=Some(at);}
            at+=1;
        }
        if at<rows.len() {assert!(rows[first].key()<rows[at].key());}
        if let Some(index)=visible {if n==1 && rows[index].valid(d) {out.push(index as u32);}}
    }
    out
}
fn fixture(i:u32)->Row {
    Row{symbol:1+i/25,signal:i%25,unit:(i%3+1) as u8,count:1+i%20,
        allowed:if i%13==0 {u32::MAX} else {0}, start:if i%17==0 {101}else{90},
        end:if i%11==0 {100}else{150}, score:(i%101) as f64/100., confidence:0.8}
}
fn main(){
    for size in [12500,250000] {
        let rows:Vec<_>=(0..size).map(fixture).collect();
        let mut times=Vec::new();
        for k in 0..19 {
            let t=Instant::now();
            let chosen=black_box(select(black_box(&rows),100));
            let ns=t.elapsed().as_nanos();
            if k>=4 {times.push(ns);}
            if k==18 {
                times.sort_unstable();
                println!("{} {} {} {}",size,chosen.len(),chosen.iter().map(|i|*i as u64).sum::<u64>(),times[7]);
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]fn exact_window_and_single_symbol(){
        let mut r=fixture(1);
        r.allowed=r.symbol;
        assert_eq!(select(&[r],90),vec![0]);
        assert_eq!(select(&[r],149),vec![0]);
        assert!(select(&[r],150).is_empty());
        r.allowed+=1;
        assert!(select(&[r],100).is_empty());
    }
    #[test]fn future_no_effect_expired_no_fallback(){
        let r=fixture(1);
        assert_eq!(select(&[r,Row{start:101,..r}],100),vec![0]);
        assert!(select(&[r,Row{start:99,end:100,..r}],100).is_empty());
        assert!(select(&[r,r],100).is_empty());
    }
    #[test]fn horizons_independent(){
        let r=Row{unit:1,..fixture(1)};
        assert_eq!(select(&[r,Row{count:15,..r},Row{unit:2,..r}],100),vec![0,1,2]);
    }
    #[test]fn reject_bad_values(){
        for bad in [Row{score:f64::NAN,..fixture(1)},Row{count:0,..fixture(1)},Row{confidence:0.,..fixture(1)}] {
            assert!(select(&[bad],100).is_empty());
        }
    }
    #[test]#[should_panic]fn reject_unsorted(){select(&[fixture(2),fixture(1)],100);}
}
