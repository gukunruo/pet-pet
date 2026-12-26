if(process.argv.includes('--probe-origin='+location.origin)){
 localStorage.setItem('mellow.welcome.v1','1')
 localStorage.setItem('mellow.dev.settings',JSON.stringify({reduceMotion:process.argv.includes('--probe-reduced')?'on':'off'}))
 sessionStorage.setItem('mellow.place-card.dismissed','1')
}
