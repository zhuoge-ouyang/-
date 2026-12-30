// 打包成单个网页：node build.cjs <装好依赖的文件夹>
// 依赖（esbuild、three）装在仓库外面：把 package.json 和 package-lock.json 复制到一个空文件夹，在那里跑 npm ci --ignore-scripts，再把那个文件夹的路径传进来。
// 成品是 ../samples/white-studio/index.html，开头记着源码的校验值：改了源码忘记重新打包，assemble.py 会停下来提醒。
const fs=require('fs'),path=require('path'),crypto=require('crypto')
const deps=path.resolve(process.argv[2]||'.','node_modules'),out=path.join(__dirname,'../samples/white-studio/index.html')
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r\n/g,'\n')
const sum=crypto.createHash('sha256')
for(const f of ['index.html','app.js','set.js','room.js','body.js','core.js','host.js','scene.js','rig.js','prompt.js','presets.js'])sum.update(f+'\0'+read(f)+'\0')      // 和 assemble.py 的 WHITE_SRC 一致
const js=require(path.join(deps,'esbuild')).buildSync({entryPoints:[path.join(__dirname,'app.js')],bundle:true,minify:true,write:false,legalComments:'none',nodePaths:[deps]}).outputFiles[0].text
const html=read('index.html').replace('name="white-studio" content="source"','name="white-studio" content="'+sum.digest('hex')+'"').replace('/* bundle */',()=>js.replace(/<\/script/gi,'<\\/script'))+'\n<!--\n'+read('THREE-LICENSE.txt')+'-->\n'
fs.mkdirSync(path.dirname(out),{recursive:true})
fs.writeFileSync(out,html)
console.log(out+'\n大小 '+Buffer.byteLength(html)+' 字节，sha256 '+crypto.createHash('sha256').update(html).digest('hex'))
