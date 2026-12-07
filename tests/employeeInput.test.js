import assert from 'node:assert/strict';
import test from 'node:test';
import {progressiveMoney,moneyFromPaste} from '../shared/moneyMask.js';
import {formatCpf,formatCnpj,formatPhone,validCpf,validCnpj,normalizePix} from '../shared/employeeInput.js';

test('centavos progressivos e colagem brasileira preservam valor decimal',()=>{
  for(const [typed,expected] of [['1','0.01'],['12','0.12'],['122','1.22'],['1220','12.20'],['12200','122.00'],['122000','1220.00']])assert.equal(progressiveMoney(typed),expected);
  assert.equal(moneyFromPaste('R$ 1.220,00'),'1220.00');
  assert.equal(progressiveMoney('122'),'1.22');
  assert.equal(progressiveMoney('12'),'0.12');
});
test('CPF, CNPJ, telefone e chave Pix são formatados e validados',()=>{
  assert.equal(formatCpf('52998224725'),'529.982.247-25');
  assert.equal(formatCnpj('11222333000181'),'11.222.333/0001-81');
  assert.equal(formatPhone('66999999999'),'(66) 9 9999-9999');
  assert.equal(formatPhone('6633333333'),'(66) 3333-3333');
  assert.equal(validCpf('529.982.247-25'),true);
  assert.equal(validCpf('529.982.247-26'),false);
  assert.equal(validCnpj('11.222.333/0001-81'),true);
  assert.equal(normalizePix('Celular','(66) 9 9999-9999'),'+5566999999999');
  assert.throws(()=>normalizePix('Chave aleatória','123'),/inválida/);
});
