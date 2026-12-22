// Keep issue codes, short prefixes and phrases literal. Only compare whole name words.
export const canApproximateName=query=>/^\p{L}{4,40}$/u.test(query);

function closeWord(query,word){
  const limit=query.length>=5 && word.length>=7?2:1;
  if(query[0]!==word[0] || Math.abs(query.length-word.length)>limit)return false;
  // Levenshtein distance, retaining just the previous row.
  const row=Array.from({length:query.length+1},(_,j)=>j);
  for(let i=1;i<=word.length;i++){
    let diagonal=row[0];
    row[0]=i;
    for(let j=1;j<=query.length;j++){
      const above=row[j];
      row[j]=Math.min(above+1,row[j-1]+1,diagonal+Number(query[j-1]!==word[i-1]));
      diagonal=above;
    }
    if(Math.min(...row)>limit)return false;
  }
  return row[query.length]<=limit;
}

// Lower scores appear first in the autocomplete. The server uses the same typo rule.
export function nameRank(name,query){
  if(!name||!query)return Infinity;
  const lower=name.toLowerCase();
  if(lower.startsWith(query))return 0;
  const words=lower.match(/\p{L}+/gu)??[];
  if(words.some(word=>word.startsWith(query)))return 1;
  if(lower.includes(query))return 2;
  return canApproximateName(query)&&words.some(word=>closeWord(query,word))?3:Infinity;
}
