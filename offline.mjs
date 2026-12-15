import {readFileSync,writeFileSync} from 'node:fs';
const html=readFileSync('dist/index.html','utf8')
  .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/,(_,src)=>
    '<script>window.OAK_SOLO=true</script><script type="module">'+readFileSync('dist'+src,'utf8').replace(/<\/script/gi,'<\\/script')+'</script>')
  .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/,(_,href)=>
    '<style>'+readFileSync('dist'+href,'utf8')+'</style>');
writeFileSync('Iron-Oak-Solo.html',html);
