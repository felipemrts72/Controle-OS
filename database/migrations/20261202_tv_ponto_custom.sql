CREATE TABLE tv_ponto_sounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(100) NOT NULL, filename varchar(180) NOT NULL,
  format varchar(3) NOT NULL CHECK(format IN ('mp3','wav','ogg')),
  duration double precision NOT NULL CHECK(duration>0), size integer NOT NULL,
  original bytea NOT NULL, playable bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
WITH schedule(id,start_at,sound_at,end_at) AS (VALUES
 ('entry','07:25','07:30','07:35'),('lunch','10:55','11:00','11:05'),
 ('return','12:55','13:00','13:05'),('exit','17:35','17:40','17:45')),
 periods AS (SELECT p,ord,s.* FROM tv_ponto_settings CROSS JOIN LATERAL
 jsonb_array_elements(settings->'periods') WITH ORDINALITY arr(p,ord) LEFT JOIN schedule s ON s.id=p->>'id'),
 merged AS (
 SELECT ord,0 AS part,CASE WHEN id IS NULL THEN p ELSE p || jsonb_build_object('start',start_at,'soundStart',sound_at,'end',end_at,'soundEnd',end_at,'days','[1,2,3,4,5]'::jsonb) END AS p FROM periods
 UNION ALL SELECT ord,1,p || jsonb_build_object('id',gen_random_uuid()::text,'days',days) FROM periods CROSS JOIN LATERAL
 (SELECT jsonb_agg(d) days FROM jsonb_array_elements(p->'days') d WHERE d IN ('0'::jsonb,'6'::jsonb)) wk WHERE id IS NOT NULL AND days IS NOT NULL)
UPDATE tv_ponto_settings SET revision=revision+1,settings=settings || jsonb_build_object(
 'periods',(SELECT jsonb_agg(p ORDER BY ord,part) FROM merged),'testDuration',30,'lead',10,'interval',60,'mode','interval','soundId','original','limit',0);
