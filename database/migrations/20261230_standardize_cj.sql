BEGIN;
SELECT pg_advisory_xact_lock(hashtext('olimen_gestao_migrations'));
DO $$
DECLARE old_unit measurement_units%ROWTYPE; new_unit measurement_units%ROWTYPE;
BEGIN
 SELECT * INTO old_unit FROM measurement_units WHERE code='CONJ' FOR UPDATE;
 SELECT * INTO new_unit FROM measurement_units WHERE code='CJ' FOR UPDATE;
 IF new_unit.code IS NULL THEN RAISE EXCEPTION 'CJ precisa existir no cadastro central'; END IF;
 IF old_unit.code IS NOT NULL AND (old_unit.commercial_precision IS DISTINCT FROM new_unit.commercial_precision OR old_unit.industrial_precision IS DISTINCT FROM new_unit.industrial_precision OR old_unit.is_fractional IS DISTINCT FROM new_unit.is_fractional) THEN RAISE EXCEPTION 'Precisões de CONJ e CJ incompatíveis'; END IF;
END $$;
CREATE FUNCTION pg_temp.canonical_cj_units(value jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE result jsonb; pair record;
BEGIN
 IF jsonb_typeof(value)='object' THEN
  result='{}'::jsonb;
  FOR pair IN SELECT key,val FROM jsonb_each(value) AS e(key,val) LOOP
   IF pair.key IN ('measurement_unit_code','measurement_unit_snapshot','unit_code','unit') AND jsonb_typeof(pair.val)='string' AND upper(trim(pair.val #>> '{}'))='CONJ' THEN result=result||jsonb_build_object(pair.key,'CJ');
   ELSE result=result||jsonb_build_object(pair.key,pg_temp.canonical_cj_units(pair.val)); END IF;
  END LOOP;
  RETURN result;
 ELSIF jsonb_typeof(value)='array' THEN RETURN COALESCE((SELECT jsonb_agg(pg_temp.canonical_cj_units(val) ORDER BY pos) FROM jsonb_array_elements(value) WITH ORDINALITY AS a(val,pos)),'[]'::jsonb);
 ELSE RETURN value; END IF;
END $$;
DO $$
DECLARE c record;
BEGIN
 FOR c IN SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=current_schema() AND column_name IN ('measurement_unit_code','measurement_unit_snapshot','unit_code','unit') AND data_type IN ('text','character varying') AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname=current_schema()) AND table_name NOT IN ('audit_logs','measurement_unit_change_audit') LOOP
  EXECUTE format('UPDATE %I SET %I=''CJ'' WHERE upper(trim(%I))=''CONJ''',c.table_name,c.column_name,c.column_name);
 END LOOP;
 FOR c IN SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=current_schema() AND data_type='jsonb' AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname=current_schema()) AND table_name NOT IN ('audit_logs','measurement_unit_change_audit','schema_migrations') LOOP
  EXECUTE format('UPDATE %I SET %I=pg_temp.canonical_cj_units(%I) WHERE %I::text ~ %L AND %I IS DISTINCT FROM pg_temp.canonical_cj_units(%I)',c.table_name,c.column_name,c.column_name,c.column_name,'"(unit|unit_code|measurement_unit_code|measurement_unit_snapshot)"[[:space:]]*:[[:space:]]*"[[:space:]]*[Cc][Oo][Nn][Jj][[:space:]]*"',c.column_name,c.column_name);
 END LOOP;
END $$;
UPDATE measurement_units SET aliases=ARRAY(SELECT DISTINCT alias FROM unnest(aliases||ARRAY['cj','conj','conjunto','conjuntos']) alias ORDER BY alias),is_active=TRUE,symbol='cj' WHERE code='CJ';
DELETE FROM measurement_units WHERE code='CONJ';
ALTER TABLE measurement_units ADD CONSTRAINT measurement_units_conj_replaced_by_cj CHECK(upper(trim(code))<>'CONJ');
COMMIT;
