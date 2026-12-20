// Gera o Word (docs/manuais) e o PDF (baixado pela página de Ajuda) a partir do mesmo texto da
// página: src/lib/ajuda/<modulo>/conteudo.js.
//   node scripts/manuais/gerar.cjs vendas
// Precisa do Word instalado e da biblioteca docx (npm i --no-save docx).
const path=require('path');const {pathToFileURL}=require('url');const {execFileSync}=require('child_process');
const raiz=path.resolve(__dirname,'../..');const mod=process.argv[2];
if(!/^[a-z-]+$/.test(mod||'')){console.error('Informe o módulo. Ex.: node scripts/manuais/gerar.cjs vendas');process.exit(1)}
const pasta=path.join(raiz,'src/lib/ajuda',mod);
(async()=>{
 const man=(await import(pathToFileURL(path.join(pasta,'conteudo.js')))).default;
 const m=require('./base.cjs')(path.join(pasta,'img'));man.conteudo(m);
 const docx=path.join(raiz,'docs/manuais',man.arquivo+'.docx'),pdf=path.join(pasta,man.arquivo+'.pdf');
 await m.salvar(docx,man.titulo,man.resumo,man.versao);
 execFileSync('powershell',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'pdf.ps1'),docx,pdf],{stdio:'inherit'});
 require('fs').copyFileSync(pdf,path.join(raiz,'docs/manuais',man.arquivo+'.pdf')); // cópia junto do Word, para enviar ao cliente
 console.log('ok',pdf);
})();
