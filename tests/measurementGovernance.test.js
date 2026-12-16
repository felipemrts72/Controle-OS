import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMeasurementUnit,presentLegacyMeasurementUnit } from '../backend/src/services/measurementUnitService.js';
const units=[{code:'UN',name:'Unidade',aliases:['un','unidade','unidades'],commercial_precision:0,industrial_precision:6,is_fractional:false},{code:'KG',name:'Quilograma',aliases:['kg','quilograma','quilogramas'],commercial_precision:2,industrial_precision:6,is_fractional:true}];
const client={query:async()=>({rows:units})};
test('normalizes only known units and preserves missing legacy values',async()=>{
 assert.equal((await resolveMeasurementUnit('Unidades',client)).code,'UN');
 assert.equal((await resolveMeasurementUnit('kg',client)).commercial_precision,2);
 await assert.rejects(()=>resolveMeasurementUnit('arbitrária',client),/não pertence/);
 await assert.rejects(()=>resolveMeasurementUnit('',client),/Informe/);
 assert.equal(presentLegacyMeasurementUnit(null,units).code,'');
 assert.equal(presentLegacyMeasurementUnit('desconhecida',units).original,'desconhecida');
});
test('ambiguous aliases require review',async()=>{
 const ambiguous=[...units,{code:'OUTRA',name:'Outra',aliases:['unidade']}];
 await assert.rejects(()=>resolveMeasurementUnit('unidade',{query:async()=>({rows:ambiguous})}),/ambígua/);
 assert.equal(presentLegacyMeasurementUnit('unidade',ambiguous).is_legacy,true);
});
test('canonical legacy codes take precedence over repeated descriptive names',async()=>{
 const catalog=[{code:'BARRA',name:'Barra',aliases:['barras']},{code:'BR',name:'Barra',aliases:['br']}];
 assert.equal((await resolveMeasurementUnit('BARRA',{query:async()=>({rows:catalog})})).code,'BARRA');
 assert.equal((await resolveMeasurementUnit('BR',{query:async()=>({rows:catalog})})).code,'BR');
});
