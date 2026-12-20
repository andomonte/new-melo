// Base visual dos manuais no Word (capa, sumário, figuras, tabelas e avisos). Usada por gerar.cjs.
const fs=require('fs');const D=require('docx');
const {Paragraph,TextRun,Table,TableRow,TableCell,ImageRun,WidthType,ShadingType,BorderStyle,AlignmentType,HeadingLevel,LevelFormat}=D;
const F='Arial',AZ='2F5597',AZ2='2F79B7',CL='EEF4FA',W=9900;
const rs=(s,o={})=>String(s).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(x=>x.startsWith('**')?new TextRun({text:x.slice(2,-2),bold:true,...o}):new TextRun({text:x,...o}));
module.exports=function(pastaImg){
const out=[],nums=[];let fig=0;
const m={};
m.p=(s,o={})=>out.push(new Paragraph({children:rs(s),spacing:{after:120,line:276},...o}));
m.h1=s=>out.push(new Paragraph({text:s,heading:HeadingLevel.HEADING_1,pageBreakBefore:true}));
m.h2=s=>out.push(new Paragraph({text:s,heading:HeadingLevel.HEADING_2}));
m.h3=s=>out.push(new Paragraph({text:s,heading:HeadingLevel.HEADING_3}));
m.ul=(...a)=>a.forEach(s=>out.push(new Paragraph({children:rs(s),numbering:{reference:'bul',level:0},spacing:{after:70,line:264}})));
m.ol=(...a)=>{const r='n'+(nums.length+1);nums.push(r);a.forEach((s,i)=>out.push(new Paragraph({children:rs(s),numbering:{reference:r,level:0},keepNext:i<a.length-1,spacing:{after:80,line:264}})))};
m.img=(n,cap,w=640)=>{const b=fs.readFileSync(`${pastaImg}/${n}.png`);const iw=b.readUInt32BE(16),ih=b.readUInt32BE(20);
 out.push(new Paragraph({alignment:AlignmentType.CENTER,keepNext:true,spacing:{before:140,after:60},children:[new ImageRun({type:'png',data:b,transformation:{width:w,height:Math.round(w*ih/iw)},altText:{title:cap,description:cap,name:n},outline:{type:'solidFill',solidFillType:'rgb',value:'BFBFBF',width:6350}})]}));
 out.push(new Paragraph({alignment:AlignmentType.CENTER,spacing:{after:200},children:[new TextRun({text:`Figura ${++fig}. ${cap}`,size:18,color:'595959'})]}))};
const bd={style:BorderStyle.SINGLE,size:4,color:'C9D3DF'},bds={top:bd,bottom:bd,left:bd,right:bd};
const cel=(s,w,cor,run={},kn)=>new TableCell({width:{size:w,type:WidthType.DXA},borders:bds,margins:{top:60,bottom:60,left:100,right:100},...(cor?{shading:{type:ShadingType.CLEAR,fill:cor,color:'auto'}}:{}),verticalAlign:'center',children:[new Paragraph({children:rs(s,{size:20,...run}),keepNext:kn,spacing:{after:0}})]});
m.tab=(cab,lin,ws)=>{const t=ws.reduce((a,b)=>a+b);ws=ws.map(x=>Math.round(x*W/t));ws[ws.length-1]+=W-ws.reduce((a,b)=>a+b);
 const curta=lin.length<=10;
 out.push(new Table({width:{size:W,type:WidthType.DXA},columnWidths:ws,rows:[
  new TableRow({tableHeader:true,cantSplit:true,children:cab.map((c,i)=>cel(c,ws[i],AZ2,{bold:true,color:'FFFFFF'},true))}),
  ...lin.map((l,k)=>new TableRow({cantSplit:true,children:l.map((c,i)=>cel(c,ws[i],k%2?CL:undefined,{},curta&&k<lin.length-1))}))]}));
 out.push(new Paragraph({text:'',spacing:{after:100}}))};
const nota=(t,s,cor,b)=>out.push(new Paragraph({children:[new TextRun({text:t+' ',bold:true}),...rs(s)],shading:{type:ShadingType.CLEAR,fill:cor,color:'auto'},border:{left:{style:BorderStyle.SINGLE,size:24,color:b,space:8}},indent:{left:200,right:100},spacing:{before:120,after:180,line:264},keepLines:true}));
m.dica=s=>nota('Dica.',s,'E8F3EA','3C8D4A');
m.aten=s=>nota('Atenção.',s,'FFF6E0','E0A100');
m.salvar=async(arq,titulo,sub,versao)=>{
 const logo=fs.readFileSync(__dirname+'/../../public/images/logoPdf.png');
 const capa=[new Paragraph({spacing:{before:1800,after:1500},children:[new ImageRun({type:'png',data:logo,transformation:{width:300,height:85},altText:{title:'Melo',description:'Logo da Melo Distribuidora de Peças',name:'logo'}})]}),
  new Paragraph({spacing:{after:120},children:[new TextRun({text:'SysMelo',size:30,color:AZ2,bold:true})]}),
  new Paragraph({heading:HeadingLevel.TITLE,children:[new TextRun(titulo)]}),
  new Paragraph({spacing:{before:120,after:2600},children:[new TextRun({text:sub,size:26,color:'595959'})]}),
  new Paragraph({border:{top:{style:BorderStyle.SINGLE,size:12,color:AZ2,space:10}},children:[new TextRun({text:versao,size:22,color:'404040'})]})];
 const suma=[new Paragraph({pageBreakBefore:true,spacing:{after:240},children:[new TextRun({text:'Sumário',size:34,bold:true,color:AZ})]}),new D.TableOfContents('Sumário',{hyperlink:true,headingStyleRange:'1-2'})];
 const est=(size,before,after,color)=>({run:{font:F,size,bold:true,color},paragraph:{spacing:{before,after},keepNext:true}});
 const cinza=t=>new TextRun({...(typeof t==='string'?{text:t}:{children:t}),size:17,color:'7F7F7F'});
 const doc=new D.Document({creator:'SysMelo',title:titulo+' - SysMelo',styles:{paragraphStyles:[{id:'TOC1',name:'toc 1',basedOn:'Normal',next:'Normal',run:{size:21,bold:true},paragraph:{spacing:{before:60,after:10}}},{id:'TOC2',name:'toc 2',basedOn:'Normal',next:'Normal',run:{size:20},paragraph:{spacing:{before:0,after:0},indent:{left:220}}}],default:{document:{run:{font:F,size:22}},title:est(64,0,120,AZ),heading1:est(34,0,200,AZ),heading2:est(26,300,120,AZ2),heading3:est(23,220,100,'404040')}},
  numbering:{config:[{reference:'bul',levels:[{level:0,format:LevelFormat.BULLET,text:'•',alignment:AlignmentType.LEFT,style:{paragraph:{indent:{left:500,hanging:260}}}}]},...nums.map(r=>({reference:r,levels:[{level:0,format:LevelFormat.DECIMAL,text:'%1.',alignment:AlignmentType.LEFT,style:{paragraph:{indent:{left:560,hanging:380}}}}]}))]},
  sections:[{properties:{titlePage:true,page:{size:{width:11906,height:16838},margin:{top:1150,bottom:1080,left:1003,right:1003}}},
   headers:{default:new D.Header({children:[new Paragraph({children:[cinza('SysMelo · '+titulo)]})]}),first:new D.Header({children:[new Paragraph('')]})},
   footers:{default:new D.Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[cinza(['Página ',D.PageNumber.CURRENT])]})]}),first:new D.Footer({children:[new Paragraph('')]})},
   children:[...capa,...suma,...out]}]});
 fs.writeFileSync(arq,await D.Packer.toBuffer(doc));console.log('ok',arq,'figuras',fig);
};
return m};
