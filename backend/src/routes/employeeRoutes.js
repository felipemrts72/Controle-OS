import {employeeIndicators} from '../services/employeeIndicators.js';
import express, { Router } from 'express';
import * as payments from '../controllers/employeePaymentController.js';
import * as compensation from '../controllers/employeeCompensationController.js';
import * as standards from '../services/employeeSalaryStandardService.js';
import {query as databaseQuery} from '../database/pool.js';
import {
  auditIndex,
  advancesProfile,
  completeProfile,
  dependentDestroy,
  dependentStore,
  dependentUpdate,
  dependentsIndex,
  documentDestroy,
  documentShow,
  documentStore,
  documentsIndex,
  employeeIncompleteReportPdf,
  employeeIncompleteReportPreview,
  index,
  listReportPdf,
  listReportExcel,
  incompleteReportPdf,
  incompleteReportPreview,
  mealAllowanceHistory,
  mealAllowanceStore,
  printData,
  profilePdf,
  quickStore,
  salaryHistory,
  salaryStore,
  show,
  store,
  update,
  updateStatus,
} from '../controllers/employeeController.js';
import { authenticate, requireAnyPermission, requirePermission } from '../middlewares/authMiddleware.js';

export const employeeRoutes = Router();

employeeRoutes.use(authenticate);
const paymentRoutes = Router();
paymentRoutes.use(requirePermission('employees.view'), requirePermission('employees.salary.view'));
paymentRoutes.get('/', payments.list);
paymentRoutes.get('/employees', requireAnyPermission('employees.salary.manage', 'employees.manage'), payments.employees);
paymentRoutes.get('/:id/pdf', requirePermission('employees.profile.print'), payments.pdf);
paymentRoutes.get('/:id', payments.show);
paymentRoutes.post('/', requireAnyPermission('employees.salary.manage', 'employees.manage'), payments.save);
paymentRoutes.put('/:id', requireAnyPermission('employees.salary.manage', 'employees.manage'), payments.save);
paymentRoutes.post('/:id/finalize', requireAnyPermission('employees.salary.manage', 'employees.manage'), payments.finalize);
paymentRoutes.post('/:id/employees/:employeeId/paid',requireAnyPermission('employees.salary.manage','employees.manage','employees.payments.correct_finalized'),payments.mark);
employeeRoutes.use('/payments', paymentRoutes);
const salaryStandards=Router();
const respond=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req)).then(result=>res.json(result)).catch(next);
salaryStandards.get('/match',requireAnyPermission('employees.create','employees.edit','employees.manage','employees.salary.view'),respond(async req=>{
 const match=await standards.matchingStandard({query:databaseQuery},req.query.job_title,req.query.sector_id);
 return match?{id:match.id,job_title:match.job_title,sector_id:match.sector_id,salary:match.salary}:null;
}));
salaryStandards.use(requirePermission('employees.view'),requirePermission('employees.salary.view'),requireAnyPermission('employees.salary_standards.view','employees.salary_standards.manage'));
salaryStandards.get('/',respond(()=>standards.listSalaryStandards()));
salaryStandards.get('/options',respond(()=>standards.salaryStandardOptions()));
salaryStandards.get('/:id',respond(req=>standards.getSalaryStandard(req.params.id)));
salaryStandards.get('/:id/preview',respond(req=>standards.previewSalaryStandard(req.params.id,req.query.salary)));
salaryStandards.post('/',requirePermission('employees.salary_standards.manage'),respond(req=>standards.saveSalaryStandard(null,req.body,req.user)));
salaryStandards.put('/:id',requirePermission('employees.salary_standards.manage'),respond(req=>standards.saveSalaryStandard(req.params.id,req.body,req.user)));
salaryStandards.post('/:id/deactivate',requirePermission('employees.salary_standards.manage'),respond(req=>standards.deactivateSalaryStandard(req.params.id,req.body.version,req.user)));
employeeRoutes.use('/salary-standards',salaryStandards);
employeeRoutes.get('/compensation/employees', compensation.employees);
employeeRoutes.get('/compensation/report', compensation.report);
employeeRoutes.get('/compensation/report-pdf', compensation.pdf);
employeeRoutes.post('/:id/compensation', compensation.update);

employeeRoutes.get('/indicators', requirePermission('employees.view'), requirePermission('employees.indicators.view'), respond(req=>employeeIndicators(req.user,req.query)));
employeeRoutes.get('/', requirePermission('employees.view'), index);
employeeRoutes.get('/report-pdf', requirePermission('employees.view'), requirePermission('employees.profile.print'), listReportPdf);
employeeRoutes.get('/report-excel', requirePermission('employees.view'), requirePermission('employees.profile.print'), listReportExcel);
employeeRoutes.post('/', requirePermission('employees.create'), store);
employeeRoutes.post('/quick', requirePermission('employees.create'), quickStore);
employeeRoutes.get('/incomplete-report', requirePermission('employees.profile.print'), incompleteReportPreview);
employeeRoutes.get('/incomplete-report-pdf', requirePermission('employees.profile.print'), incompleteReportPdf);
employeeRoutes.post('/incomplete-report-pdf', requirePermission('employees.profile.print'), incompleteReportPdf);
employeeRoutes.get('/:id', requirePermission('employees.view'), show);
employeeRoutes.put('/:id', requireAnyPermission('employees.edit', 'employees.manage'), update);
employeeRoutes.post('/:id/complete-profile', requireAnyPermission('employees.create', 'employees.edit', 'employees.manage'), completeProfile);
employeeRoutes.patch('/:id/status', requireAnyPermission('employees.deactivate', 'employees.edit', 'employees.manage'), updateStatus);

employeeRoutes.get('/:id/salary-history', requirePermission('employees.salary.view'), salaryHistory);
employeeRoutes.post('/:id/salary', requireAnyPermission('employees.salary.manage', 'employees.manage'), salaryStore);
employeeRoutes.get('/:id/meal-allowance-history', requirePermission('employees.meal_allowance.view'), mealAllowanceHistory);
employeeRoutes.post('/:id/meal-allowance', requireAnyPermission('employees.meal_allowance.manage', 'employees.manage'), mealAllowanceStore);

employeeRoutes.get('/:id/dependents', requirePermission('employees.dependents.view'), dependentsIndex);
employeeRoutes.post('/:id/dependents', requireAnyPermission('employees.dependents.manage', 'employees.manage'), dependentStore);
employeeRoutes.put('/:id/dependents/:dependentId', requireAnyPermission('employees.dependents.manage', 'employees.manage'), dependentUpdate);
employeeRoutes.delete('/:id/dependents/:dependentId', requireAnyPermission('employees.dependents.manage', 'employees.manage'), dependentDestroy);

employeeRoutes.get('/:id/documents', requirePermission('employees.documents.view'), documentsIndex);
employeeRoutes.post(
  '/:id/documents',
  requireAnyPermission('employees.create', 'employees.documents.manage', 'employees.manage'),
  express.raw({ type: ['application/pdf', 'image/jpeg', 'image/png'], limit: process.env.EMPLOYEE_DOCUMENT_MAX_BYTES || '10mb' }),
  documentStore,
);
employeeRoutes.get('/:id/documents/:documentId', requirePermission('employees.documents.view'), documentShow);
employeeRoutes.delete('/:id/documents/:documentId', requireAnyPermission('employees.documents.manage', 'employees.manage'), documentDestroy);

employeeRoutes.get('/:id/profile-print-data', requirePermission('employees.profile.print'), printData);
employeeRoutes.get('/:id/profile-pdf', requirePermission('employees.profile.print'), profilePdf);
employeeRoutes.get('/:id/incomplete-report', requirePermission('employees.profile.print'), employeeIncompleteReportPreview);
employeeRoutes.get('/:id/incomplete-report-pdf', requirePermission('employees.profile.print'), employeeIncompleteReportPdf);
employeeRoutes.post('/:id/incomplete-report-pdf', requirePermission('employees.profile.print'), employeeIncompleteReportPdf);
employeeRoutes.get('/:id/audit', requireAnyPermission('employees.edit', 'employees.manage'), auditIndex);
employeeRoutes.get('/:id/advances', requirePermission('advances.view'), advancesProfile);
