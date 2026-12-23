// ビューアの一部(視点の周り)を GLB に書き出す(検証ではない。Blender の Cycles=光の反射を計算する描画 で仕上げるための材料)
//   京王(3d-keio)の reference/ai_realism/export_glb.js を品川用に直したもの。違い:
//   ・視点は VIEWS の名前で選ぶ ・列車と人も書き出す
//   ・同じ視点の「素の色の絵」albedo.png も書く(光と影を消し、全体を一様に照らした絵)。ビューアの窓・車両の帯・航空写真はシェーダで塗っていて GLB に
//     乗らないので、Blender 側でこの絵を同じカメラから投影して色にする(render_cycles.py)
// 使い方: node reference/ai_realism/export_glb.js <視点の名前> <出力フォルダ>
const fs=require('fs'), path=require('path'), os=require('os');
const ROOT=path.resolve(__dirname,'../..'), HTML=path.join(ROOT,'keikyu_shinagawa_3d.html'), NAME=process.argv[2], OUTD=process.argv[3];
const PW=process.env.K8_PW||'/opt/node-tools/node_modules', T3=path.join(ROOT,'.work/node_modules/three'), THREEJS=process.env.K8_THREE||path.join(T3,'build/three.min.js');
// [カメラ s, off, 高さ, 注視点 s, off, 高さ, 画角, 時刻, 前もっての操作]
const VIEWS={ kitashinagawa:[520,-34,15,640,-6,13,48,13,''], shinagawa:[1300,-3,9,1430,3,4,50,13,''], yatsuyama:[880,-62,18,975,-2,14,48,13,''], saikaihatsu:[1255,-95,42,1420,-15,22,55,13,'PLAN.set(true)'] };
fs.mkdirSync(OUTD,{recursive:true});
const EXPORTER=path.join(T3,'examples/js/exporters/GLTFExporter.js');
const OUT=fs.mkdtempSync(path.join(os.tmpdir(),'kglb-')), PAGE=path.join(OUT,'page.html');
let src=fs.readFileSync(HTML,'utf8');
src=src.replace(/<script src="https?:\/\/[^"]*three[^"]*"><\/script>/,'<script src="three.min.js"></script>\n<script src="GLTFExporter.js"></script>');
fs.writeFileSync(PAGE,src); fs.copyFileSync(THREEJS,path.join(OUT,'three.min.js')); fs.copyFileSync(EXPORTER,path.join(OUT,'GLTFExporter.js'));
for(const nm of ['plateau_bldg.js','plateau_land.js','plateau_dem.js','gsi_rail.js','gsi_trees.js']){const pl=path.join(path.dirname(HTML),nm); if(fs.existsSync(pl)) fs.copyFileSync(pl,path.join(OUT,nm));}
(async()=>{
  const {chromium}=require(path.resolve(PW,'playwright-core'));
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--no-sandbox']});
  const W=1280,H=720, p=await b.newPage({viewport:{width:W,height:H}});
  const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error') errs.push(m.text());});
  await p.addInitScript(`(()=>{let a=20260701>>>0;Math.random=()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};})()`);
  await p.goto('file://'+PAGE,{timeout:300000});
  await p.waitForFunction('window.CINE!==undefined',{timeout:300000});
  await p.waitForFunction('window.KEIO_READY!==false&&!document.getElementById("loading")',{timeout:300000});
  await p.waitForFunction('typeof PTX_READY==="undefined"||PTX_READY.all',{timeout:300000});
  const meta=await p.evaluate(async([W,H,VW])=>{
    CINE.begin(); renderer.setPixelRatio(1); renderer.setSize(W,H,false); camera.aspect=W/H; camera.updateProjectionMatrix();
    if(VW[8]) (0,eval)(VW[8]); CINE.setTime(VW[7]);
    const q=frame(VW[0],VW[1]), l=frame(VW[3],VW[4]), VIEW={pos:[q.x,VW[2],q.z], look:[l.x,VW[5],l.z]};
    const go=()=>{ camera.fov=VW[6]; camera.updateProjectionMatrix(); camera.position.set(...VIEW.pos); camera.lookAt(...VIEW.look); cam.tx=VIEW.look[0]; cam.tz=VIEW.look[2]; };
    go(); if(ORTHO_MGR) await ORTHO_MGR.settle(20000); for(let i=0;i<3;i++){ go(); CINE.render(); }          // 近くの形(LOD)と航空写真を作らせる
    const T=new THREE.Vector3(l.x,0,l.z), R=700;
    const group=new THREE.Group(); let nMesh=0,nInst=0,nBakedV=0, skip={people:0,train:0,far:0,pts:0,zero:0};
    const inR=o=>{ const g=o.geometry; if(!g.boundingSphere) g.computeBoundingSphere(); if(!g.boundingSphere) return false;
      const c=g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld); c.y=0; return c.distanceTo(T)<R+Math.min(g.boundingSphere.radius,600); };
    const underTrain=o=>{ for(let q2=o;q2;q2=q2.parent){ const ud=q2.userData||{}; if(ud.series||ud.xcar||ud.xtrain||ud.body) return true; } return false; };
    // 材質は色・粗さ・透明だけの簡単な物に(画像とシェーダの塗りは素の色の絵で運ぶ)
    const PM=new Map(), plain=m=>{ if(Array.isArray(m)) return m.map(plain); let q=PM.get(m); if(!q){ q=new THREE.MeshStandardMaterial({color:m.color?m.color.clone():0xffffff,roughness:m.roughness!==undefined?m.roughness:0.85,metalness:0,vertexColors:!!m.vertexColors,side:m.side}); q.name=(m===MAT.glass?'glass':'m')+PM.size; PM.set(m,q); } return q; };
    const m4=new THREE.Matrix4(), n3=new THREE.Matrix3();
    scene.updateMatrixWorld(true);
    scene.traverse(o=>{
      if(!o.visible) return; let vp=o.parent; while(vp){ if(!vp.visible) return; vp=vp.parent; }
      if(o.isPoints){skip.pts++; return;}
      if(o===skyDome) return;
      if(o.isInstancedMesh){
        const g=o.geometry;
        const PK=g.attributes.aPK, MW=g.attributes.iMW;                       // 人:部品の番号(aPK.x)が、その人の持つ部品(iMW.x のビット)に無ければ捨てる
        // 外接球では見ない(近くの木 CITY.treeNear などは形の外接球が原点のままで、半径の判定が誤って落とす)。個々のインスタンスの位置で選ぶ
        // 焼き込み:行列を掛けた頂点・法線・色(樹冠はインスタンス色を aTint で混ぜる)
        const pos=g.attributes.position, nor=g.attributes.normal, col=g.attributes.color, tint=g.attributes.aTint;
        const P=[],N=[],C=[],I=[]; const v=new THREE.Vector3(), nv=new THREE.Vector3(), ic=new THREE.Color();
        for(let i=0;i<o.count&&nBakedV<2.6e6;i++){
          o.getMatrixAt(i,m4);
          const sc=Math.hypot(m4.elements[0],m4.elements[1],m4.elements[2]); if(sc<1e-4){skip.zero++; continue;}
          m4.premultiply(o.matrixWorld); n3.getNormalMatrix(m4);
          { const dx=m4.elements[12]-T.x, dz=m4.elements[14]-T.z; if(Math.hypot(dx,dz)>R+30){skip.far++; continue;} }
          if(o.instanceColor) ic.fromBufferAttribute(o.instanceColor,i); else ic.setRGB(1,1,1);
          const v0=P.length/3;
          for(let k=0;k<pos.count;k++){
            v.fromBufferAttribute(pos,k).applyMatrix4(m4); P.push(v.x,v.y,v.z);
            if(nor){ nv.fromBufferAttribute(nor,k).applyMatrix3(n3).normalize(); N.push(nv.x,nv.y,nv.z); } else N.push(0,1,0);
            let r=1,g2=1,b2=1; if(col){ r=col.getX(k); g2=col.getY(k); b2=col.getZ(k); }
            const t=tint?tint.getX(k):(o.instanceColor?1:0);
            C.push(r*(1+(ic.r-1)*t), g2*(1+(ic.g-1)*t), b2*(1+(ic.b-1)*t));
          }
          if(g.index) for(let k=0;k<g.index.count;k+=3){ const a=g.index.array; if(PK&&!((MW.getX(i)>>PK.getX(a[k]))&1)) continue; I.push(v0+a[k],v0+a[k+1],v0+a[k+2]); } else for(let k=0;k<pos.count;k++) I.push(v0+k);
          nBakedV+=pos.count;
        }
        if(!P.length) return;
        const ng=new THREE.BufferGeometry();
        ng.setAttribute('position',new THREE.Float32BufferAttribute(P,3));
        if(!tint) ng.setAttribute('normal',new THREE.Float32BufferAttribute(N,3));      // 樹冠(aTint)の法線は描画用に細工してあるので渡さない(Blender が面から作る)
        ng.setAttribute('color',new THREE.Float32BufferAttribute(C,3));
        ng.setIndex(I);
        const mat=plain(Array.isArray(o.material)?o.material[0]:o.material).clone(); mat.vertexColors=true;
        const nm=new THREE.Mesh(ng,mat); nm.name=(o.name||'inst')+'_baked'; group.add(nm); nInst++;
        return;
      }
      if(!o.isMesh) return;                                // 電線(線)は太さが無いので Cycles では描かない
      if(underTrain(o)) skip.train++;                       // 列車も書き出す(数だけ数える)
      if(!inR(o)){skip.far++; return;}
      // 形は属性だけ写した別の入れ物にする(元を変えると素の色の絵が壊れる)。頂点数の合わない属性は外す(glTF の取り込みが落ちる)
      const g0=o.geometry, pc=g0.attributes.position?g0.attributes.position.count:0; if(!pc) return; const g=new THREE.BufferGeometry();
      for(const k of ['position','normal','color']) if(g0.attributes[k]&&g0.attributes[k].count===pc) g.setAttribute(k,g0.attributes[k]);
      if(g0.index) g.setIndex(g0.index); for(const q of g0.groups) g.addGroup(q.start,q.count,q.materialIndex); if(g0.drawRange.count!==Infinity) g.setDrawRange(g0.drawRange.start,g0.drawRange.count);
      const c=new THREE.Mesh(g,plain(o.material)); c.matrix.copy(o.matrixWorld); c.matrixAutoUpdate=false;
      c.position.set(0,0,0); c.quaternion.identity(); c.scale.set(1,1,1); c.matrix.decompose(c.position,c.quaternion,c.scale);
      group.add(c); nMesh++;
    });
    // Three.js 側の絵(比較用)
    const png=(()=>{ for(let i=0;i<2;i++) CINE.render(); return renderer.domElement.toDataURL('image/png'); })();
    // 素の色の絵:光と影・映り込み・空・霧・人工の発光を消し、一様な光だけで描く。2倍の大きさ
    // 空の色(素の色の絵の背景)が画素で何色になるか(出力の色変換を通した値)を、背景だけ描いて測る
    const key=()=>{ const g=renderer.getContext(), b=new Uint8Array(4); renderer.clear(); g.readPixels(1,1,1,1,g.RGBA,g.UNSIGNED_BYTE,b); return b; };
    const albedo=(()=>{ const L=[], M=new Set(), keep=[]; scene.traverse(o=>{ if(o.isLight&&o.visible){L.push(o);o.visible=false;} if(o.isLine&&o.visible){keep.push(o);o.visible=false;} if(o.isMesh||o.isInstancedMesh) for(const m of [].concat(o.material)) M.add(m); });
      const S=[]; for(const m of M){ S.push([m,m.envMapIntensity,m.metalness,m.reflectivity]); if(m.envMapIntensity!==undefined) m.envMapIntensity=0; if(m.metalness!==undefined) m.metalness=0; if(m.reflectivity!==undefined) m.reflectivity=0; }
      const fog=scene.fog, tm=renderer.toneMapping, sd=skyDome.visible, env=scene.environment, A=new THREE.AmbientLight(0xffffff,1); scene.fog=null; scene.environment=null; skyDome.visible=false; scene.add(A); const bg0=scene.background, cc0=renderer.getClearColor(new THREE.Color()).clone(), ca0=renderer.getClearAlpha(); scene.background=null; renderer.setClearColor(0xc9d9e6,1); renderer.toneMapping=THREE.NoToneMapping;
      for(const m of M) m.needsUpdate=true; renderer.setSize(W*2,H*2,false); go(); renderer.setRenderTarget(null); renderer.render(scene,camera); const cv=document.createElement('canvas'); cv.width=W*2; cv.height=H*2; const c2=cv.getContext('2d'); c2.drawImage(renderer.domElement,0,0);
      const id=c2.getImageData(0,0,W*2,H*2), a=id.data, ky=key(); for(let i=0;i<a.length;i+=4) if(Math.abs(a[i]-ky[0])<2&&Math.abs(a[i+1]-ky[1])<2&&Math.abs(a[i+2]-ky[2])<2) a[i+3]=0; c2.putImageData(id,0,0); const u=cv.toDataURL('image/png');      // 何も無い所(空)は透明に:Blender は GLB の色を使う
      scene.background=bg0; renderer.setClearColor(cc0,ca0);
      renderer.setSize(W,H,false); scene.remove(A); scene.fog=fog; scene.environment=env; skyDome.visible=sd; renderer.toneMapping=tm; for(const o of L.concat(keep)) o.visible=true; for(const [m,a,b,c] of S){ if(a!==undefined)m.envMapIntensity=a; if(b!==undefined)m.metalness=b; if(c!==undefined)m.reflectivity=c; } return u; })();
    const glb=await new Promise(res=>{ new THREE.GLTFExporter().parse(group,res,{binary:true,onlyVisible:false,maxTextureSize:1024}); });
    const bytes=new Uint8Array(glb); let s=''; const CH=0x8000;
    for(let i=0;i<bytes.length;i+=CH) s+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
    window.__glb=btoa(s);
    return {view:VIEW, fov:camera.fov, nMesh:nMesh, nInst:nInst, bakedV:nBakedV, skip:skip, bytes:bytes.length, png:png, albedo:albedo,
            sun:[2400,3200,1600], calls:renderer.info.render.calls};
  },[W,H,VIEWS[NAME]]);
  const n=await p.evaluate(()=>window.__glb.length);
  let b64=''; for(let i=0;i<n;i+=8_000_000) b64+=await p.evaluate(([a,b2])=>window.__glb.slice(a,b2),[i,Math.min(n,i+8_000_000)]);
  fs.writeFileSync(path.join(OUTD,'scene.glb'),Buffer.from(b64,'base64'));
  fs.writeFileSync(path.join(OUTD,'three_ref.png'),Buffer.from(meta.png.split(',')[1],'base64'));
  fs.writeFileSync(path.join(OUTD,'albedo.png'),Buffer.from(meta.albedo.split(',')[1],'base64')); delete meta.png; delete meta.albedo;
  fs.writeFileSync(path.join(OUTD,'meta.json'),JSON.stringify(meta,null,1));
  console.log(JSON.stringify({...meta,errs:errs.slice(0,4)}).slice(0,1200));
  await b.close();
})().catch(e=>{console.error(e);process.exit(1);});
