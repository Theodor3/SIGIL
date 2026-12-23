-- The last supplied day of each month becomes usable only when the next month is present.
-- Never bridge a missing month or use a single month's initial partial interval.
CREATE TABLE monthly AS
WITH edges AS (
    SELECT period, cost, day, strategy, benchmark,
           lead(day) OVER (PARTITION BY period,cost ORDER BY day) AS next_day
    FROM equity
), ends AS (
    SELECT *, lag(day) OVER w AS previous_day,
           100*(strategy / lag(strategy) OVER w - 1) AS trend_pct,
           100*(benchmark / lag(benchmark) OVER w - 1) AS fixed_pct
    FROM edges
    WHERE date_diff('month', day, next_day) = 1
    WINDOW w AS (PARTITION BY period,cost ORDER BY day)
)
SELECT period, cost, day, previous_day, trend_pct, fixed_pct, trend_pct-fixed_pct AS active_pp
FROM ends WHERE date_diff('month',previous_day,day)=1;

CREATE VIEW aligned AS
SELECT m.*, f.factor, f.ret_pct
FROM monthly m JOIN factor_returns f USING(day)
WHERE f.ret_pct IS NOT NULL;

CREATE TABLE factor_overlap AS
SELECT period,cost,factor,count(*) AS months,min(day) AS first_day,max(day) AS last_day,
       corr(trend_pct,ret_pct) AS trend_r,corr(fixed_pct,ret_pct) AS fixed_r,
       corr(active_pp,ret_pct) AS active_r
FROM aligned
GROUP BY period,cost,factor;

CREATE VIEW study_summary AS
SELECT type,status,count(*) AS studies FROM studies GROUP BY type,status;
