-- Count each eligible site once. An exact edge or overlapping state shapes
-- must not silently count as an interior match in two states.
WITH polygons AS (
  SELECT code, ST_MakeValid(ST_GeomFromGeoJSON(shape)) AS geometry
  FROM states
), points AS (
  SELECT id, ST_Point(lon, lat) AS location FROM sites
), candidates AS (
  SELECT p.id, s.code, ST_Contains(s.geometry, p.location) AS interior
  FROM points p JOIN polygons s ON ST_Intersects(s.geometry, p.location)
), assignments AS (
  SELECT id,
         CASE WHEN count(*) = 1 AND bool_and(interior) THEN min(code)
              ELSE 'ambiguous' END AS assignment
  FROM candidates
  GROUP BY id
)
SELECT coalesce(a.assignment, 'outside') AS bucket, count(*) AS sites
FROM points p LEFT JOIN assignments a USING (id)
GROUP BY 1;
