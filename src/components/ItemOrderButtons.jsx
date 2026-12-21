import {ArrowUp,ArrowDown} from 'lucide-react';
import './ItemOrderButtons.css';
export function ItemOrderButtons({index,count,onMove}){
 return <span className="item-order-actions" aria-label="Ordem do item"><button type="button" aria-label="Mover item para cima" title="Mover item para cima" disabled={index===0} onClick={()=>onMove(-1)}><ArrowUp size={16}/></button><button type="button" aria-label="Mover item para baixo" title="Mover item para baixo" disabled={index===count-1} onClick={()=>onMove(1)}><ArrowDown size={16}/></button></span>;
}
