export function moveItem(items,index,direction){
 const target=index+direction;if(!Number.isInteger(index)||![-1,1].includes(direction)||index<0||index>=items.length||target<0||target>=items.length)return items;
 const next=[...items];[next[index],next[target]]=[next[target],next[index]];return next;
}
