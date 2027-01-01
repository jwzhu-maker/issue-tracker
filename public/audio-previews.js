const audioTypes={
  mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',
  ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg; codecs=opus',weba:'audio/webm',
};
export const audioFormats=Object.keys(audioTypes);

// Both players use the same authenticated bytes. Never replace the original
// download link, even when a browser can't decode the recording.
export function bindAudio(cards,bytes,signal){
  const players=cards.map(card=>card.querySelector('audio'));
  const url=bytes&&URL.createObjectURL(new Blob([bytes],{type:audioTypes[cards[0].dataset.format]}));
  function release(){
    signal.removeEventListener('abort',release);
    for(const player of players){
      player.removeEventListener('error',release);
      if(!player.paused)player.pause();
      player.removeAttribute('src');
      if(!signal.aborted&&document.activeElement===player)player.nextElementSibling.focus({preventScroll:true});
      player.remove();
    }
    if(url)URL.revokeObjectURL(url);
  }
  if(!url)return release();
  signal.addEventListener('abort',release,{once:true});
  for(const player of players){
    player.muted=true;
    player.addEventListener('error',release);
    player.addEventListener('play',()=>{
      const details=player.closest('.details');
      if(!details||player.paused)return;
      for(const other of details.querySelectorAll('.document-card audio')){
        if(other!==player&&!other.paused)other.pause();
      }
    });
    player.src=url;
  }
}
