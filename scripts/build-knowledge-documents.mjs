import {copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {build} from 'esbuild';

// Build independent modules. Opening Knowledge (or parsing an Office document)
// should never have to fetch the PDF worker or all four document writers.
export async function buildKnowledgeDocuments(directory){
  const output=join(directory,'vendor/knowledge');
  await mkdir(output,{recursive:true});
  const packages=new Set(['node_modules/pdfjs-dist','node_modules/libheif-js','node_modules/libheif-js/libheif-wasm']);
  // Keep the self-contained WASM decoder separate so only HEIC/HEIF previews load it.
  await copyFile('node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs',join(output,'heif.js'));
  const writers={
    tiff:"export {default} from 'utif2';",
    archive:"export {Unzip,UnzipInflate} from 'fflate';",
    word:`export {Document,HeadingLevel,Packer,Paragraph,TextRun,Table,TableCell,
      TableRow,WidthType,ExternalHyperlink} from 'docx';`,
    excel:`export {default} from 'write-excel-file/universal-single-thread';
      export {workbookFeatures} from './server/workbook-features.mjs';`,
    powerpoint:"export {parse,slideToSvgFile,staticHidden} from '@web-ppt/core';",
    slides:"export {default} from 'pptxgenjs';",
    pdf:`export {PDFDocument,StandardFonts,rgb,PDFHexString,beginText,endText,showText,
      pushGraphicsState,popGraphicsState,setTextRenderingMode,setTextMatrix,setFontAndSize} from 'pdf-lib';`,
  };
  await Promise.all(Object.entries(writers).map(async([name,contents])=>{
    const {metafile}=await build({
      stdin:{contents,resolveDir:process.cwd()},outfile:join(output,name+'.js'),
      banner:{js:'/*! See licenses.txt for third-party notices. */'},metafile:true,
      bundle:true,minify:true,platform:'browser',format:'esm',target:'es2022',
    });
    for(const input of Object.keys(metafile.inputs)){
      const dir=/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1];
      if(dir)packages.add(dir);
    }
  }));
  for(const name of ['pdf','pdf.worker']){
    await copyFile('node_modules/pdfjs-dist/legacy/build/'+name+'.min.mjs',join(output,name+'.min.js'));
  }
  const notices=await Promise.all([...packages].sort().map(async dir=>{
    const license=(await readdir(dir)).find(file=>/^licen[sc]e(?:[.-]|$)/i.test(file));
    if(!license)throw Error('Missing license file for '+dir);
    return dir+'\n'+await readFile(join(dir,license),'utf8');
  }));
  await writeFile(join(output,'licenses.txt'),notices.join('\n\n'));
}
