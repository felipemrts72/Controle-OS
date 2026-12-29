import 'dotenv/config';
import {spawn} from 'node:child_process';
const url=new URL(process.env.DATABASE_URL);url.pathname='/codex_employee_pix_20261221';
const tests=['tests/manualBankResolution.test.js','tests/asaasCancellation.test.js','tests/financialChargeRecovery.test.js','tests/asaasPixReceipt.test.js','tests/automaticSaleChargeSelection.test.js','tests/immediateSaleReceipts.test.js'];
const child=spawn(process.execPath,['--test','--test-concurrency=1',...tests],{env:{...process.env,DATABASE_URL:url.toString()},stdio:'inherit'});child.on('exit',code=>process.exitCode=code);
