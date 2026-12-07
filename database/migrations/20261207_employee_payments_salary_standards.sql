SET LOCAL lock_timeout = '5s';

ALTER TABLE employee_payments ADD COLUMN reference varchar(160);
CREATE TABLE employee_payment_confirmations (
 payment_id integer NOT NULL REFERENCES employee_payments(id),
 employee_id uuid NOT NULL REFERENCES employees(id),
 paid_at timestamptz,
 paid_by uuid REFERENCES users(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(payment_id,employee_id),
 CHECK ((paid_at IS NULL) = (paid_by IS NULL))
);
CREATE TABLE employee_payment_corrections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 payment_id integer NOT NULL REFERENCES employee_payments(id),
 employee_id uuid NOT NULL REFERENCES employees(id),
 previous_paid_at timestamptz NOT NULL,
 previous_paid_by uuid NOT NULL REFERENCES users(id),
 corrected_at timestamptz NOT NULL DEFAULT now(),
 corrected_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL
);

ALTER TABLE employees ADD COLUMN pix_key_type varchar(24);
ALTER TABLE employees ADD COLUMN salary_exception_reason text;
ALTER TABLE employees ADD COLUMN salary_exception_from date;
ALTER TABLE employees ADD COLUMN salary_exception_by uuid REFERENCES users(id);
ALTER TABLE employees ADD COLUMN salary_exception_at timestamptz;

CREATE TABLE employee_salary_standards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 job_title varchar(180) NOT NULL,
 sector_id uuid NOT NULL REFERENCES sectors(id),
 salary numeric(12,2) NOT NULL CHECK(salary > 0),
 active boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL REFERENCES users(id),
 updated_at timestamptz,
 updated_by uuid REFERENCES users(id)
);
CREATE UNIQUE INDEX employee_salary_standard_active ON employee_salary_standards(lower(trim(job_title)),sector_id) WHERE active;
CREATE TABLE employee_salary_standard_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 standard_id uuid NOT NULL REFERENCES employee_salary_standards(id),
 previous_salary numeric(12,2),
 new_salary numeric(12,2) NOT NULL,
 action varchar(30) NOT NULL,
 reason text,
 actor uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO permissions(code,name,group_name) VALUES
 ('employees.salary_standards.view','Consultar padrões salariais','Administrativo'),
 ('employees.salary_standards.manage','Gerenciar padrões salariais','Administrativo'),
 ('employees.payments.correct_finalized','Corrigir pagamentos finalizados','Administrativo')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE r.slug='admin' AND p.code IN ('employees.salary_standards.view','employees.salary_standards.manage','employees.payments.correct_finalized')
ON CONFLICT DO NOTHING;
