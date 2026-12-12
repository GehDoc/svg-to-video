import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,et as n}from"./iframe-AdoMbfgy.js";import{n as r,t as i}from"./Button-C6TYhkZC.js";import{A as a,O as o,v as s}from"./fa-BZyOVZ7V.js";import{a as c,n as l,r as u,t as ee}from"./discoverFormats-WrOu6qW5.js";import{r as te,t as d}from"./inputFormats-C5OUpwON.js";import{a as f,i as ne,n as p,o as re,r as ie,s as ae,t as oe}from"./Dropzone-BY2hOwbl.js";import{n as m,t as h}from"./StickyHeader-drRR6YIG.js";function g(){return(g=e((()=>{u(),c()})))()}var _;function v(){return(v=e((()=>{n(),c(),d(),g(),_=(e,t,n)=>{let r=e,i=t;if(n.preset===`720p`){let n=720/t;r=e*n,i=t*n}else if(n.preset===`1080p`){let n=1080/t;r=e*n,i=t*n}else n.preset===`original`&&(r*=n.scale,i*=n.scale);return r=Math.floor(r/2)*2,i=Math.floor(i/2)*2,{width:r,height:i}}})))()}var y;function b(){return(b=e((()=>{u(),y=e=>!!l(e)?.supportsAlpha})))()}var x,S;function C(){return(C=e((()=>{x=t(),S=({formats:e,value:t,onChange:n,disabled:r})=>{let i=e.some(e=>e.isSupported===!1);return(0,x.jsxs)(`div`,{className:`input-group`,children:[(0,x.jsx)(`label`,{htmlFor:`format`,children:`Output Format`}),(0,x.jsxs)(`select`,{id:`format`,value:t,onChange:e=>n(e.target.value),disabled:r||e.length===0,children:[(0,x.jsx)(`optgroup`,{label:`Supports Alpha`,children:e.filter(e=>e.supportsAlpha).map(e=>(0,x.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))}),(0,x.jsx)(`optgroup`,{label:`Standard`,children:e.filter(e=>!e.supportsAlpha).map(e=>(0,x.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))})]}),i&&(0,x.jsx)(`p`,{className:`hint-text hint-text--info`,children:`Some formats are disabled because they are not supported by your browser.`})]})},S.__docgenInfo={description:``,methods:[],displayName:`FormatSelector`,props:{formats:{required:!0,tsType:{name:`Array`,elements:[{name:`VideoFormat`}],raw:`VideoFormat[]`},description:``},value:{required:!0,tsType:{name:`string`},description:``},onChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(formatId: string) => void`,signature:{arguments:[{type:{name:`string`},name:`formatId`}],return:{name:`void`}}},description:``},disabled:{required:!1,tsType:{name:`boolean`},description:``}}}})))()}var w,T,E;function D(){return(D=e((()=>{w=n(),v(),b(),u(),p(),d(),f(),r(),C(),a(),m(),T=t(),E=({inputSource:e,onInputSourceChange:t,fileName:n,onFileNameChange:r,duration:a,onDurationChange:c,hold:u,onHoldChange:d,fps:f,onFpsChange:p,preset:m,onPresetChange:g,scale:v,onScaleChange:b,backgroundColor:x,onBackgroundColorChange:C,format:E,onFormatChange:D,isTransparent:O,onIsTransparentChange:k,captureMethod:A,onCaptureMethodChange:j,isDragging:M,onIsDraggingChange:N,state:P,onStartRender:F,validationError:I,originalDim:L,targetDim:R,renderedUrl:z,metadata:B,onMetadataChange:V,loop:H=!0,onLoopChange:se,detectedDuration:U,onOpenSamples:W,onClearSvg:G,onUploadError:K})=>{let[ce,le]=(0,w.useState)([]),q=P.isRendering||!!z,J=!!e,Y=q||!J,X=(0,w.useMemo)(()=>l(E),[E]),Z=(0,w.useMemo)(()=>e?te.get(e.formatId)?.capability:void 0,[e])?.supportsCaptureMethod??!0,Q=(0,w.useMemo)(()=>R||(L.width&&L.height?_(L.width,L.height,{preset:m,scale:v}):null),[R,L.width,L.height,m,v]),ue=(e,n)=>{let r=ie(e);if(!r)return;let i=ne(r);if(typeof e.size==`number`&&e.size>i){K?.(`${r.capability.label} file "${e.name}" (${Math.round(e.size/1048576)} MiB) exceeds maximum supported size (${Math.round(i/1048576)} MiB).`);return}let a=new FileReader;a.onload=i=>{let a=i.target?.result;if(a==null)return;if(!r.capability.isBinary&&typeof a==`string`&&re(a)){K?.(`File "${e.name}" contains binary archive bytes under a text extension. Keep the original .lottie or .tgs extension.`);return}let o=r.getBaseName(e.name),s=X?.extension??`.mp4`;t({formatId:r.capability.id,data:a,fileName:e.name},`${o}${s}`,n)},r.capability.isBinary?a.readAsArrayBuffer(e):a.readAsText(e)},de=e=>{e.target.files?.[0]&&ue(e.target.files[0],`file-picker`),e.target.value=``},fe=e=>{e.preventDefault(),e.stopPropagation(),N(!1);let t=e.dataTransfer.files?.[0];t&&ae(t)&&ue(t,`drag-and-drop`)},$=(0,w.useCallback)(e=>{let t=l(e);D(e),t&&(r(n.replace(/\.[^/.]+$/,t.extension)),t.supportsAlpha||k(!1))},[n,r,D,k]);return(0,w.useEffect)(()=>{let e=!1;return ee(Q||void 0).then(t=>{if(e)return;le(t);let n=t.find(e=>e.id===E);if(n&&n.isSupported===!1){let e=t.find(e=>e.isSupported!==!1);e&&$(e.id)}}),()=>{e=!0}},[Q,E,$]),(0,T.jsxs)(`aside`,{className:`config-panel`,children:[(0,T.jsxs)(`div`,{className:`config-content`,tabIndex:0,"aria-label":`Configuration sections`,children:[(0,T.jsxs)(`section`,{id:`studio-source`,className:`config-section ${q?`is-locked`:``}`,"aria-disabled":q,children:[(0,T.jsx)(h,{as:`h2`,"aria-disabled":q,children:`1. Source`}),(0,T.jsx)(oe,{inputSource:e,isDragging:M,setIsDragging:N,onFileChange:de,onDrop:fe,disabled:q}),(0,T.jsxs)(`div`,{className:`source-actions`,children:[W&&(0,T.jsxs)(i,{variant:`secondary`,className:`source-action-btn`,onClick:W,disabled:q,type:`button`,"aria-label":`Browse sample animations`,children:[(0,T.jsx)(s,{size:12,className:`btn-icon`}),` Browse Samples`]}),G&&(0,T.jsxs)(i,{variant:`secondary`,className:`source-action-btn source-action-btn--clear`,onClick:G,disabled:!J||q,type:`button`,"aria-label":`Clear active animation and return to home screen`,children:[(0,T.jsx)(o,{size:12,className:`btn-icon`}),` Clear File`]})]})]}),(0,T.jsxs)(`section`,{className:`config-section ${Y?`is-locked`:``}`,"aria-disabled":Y,children:[(0,T.jsx)(h,{as:`h2`,"aria-disabled":Y,children:`2. Format`}),(0,T.jsx)(S,{formats:ce,value:E,onChange:$,disabled:Y}),(0,T.jsx)(`div`,{className:`input-group`,children:(0,T.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,T.jsx)(`input`,{type:`checkbox`,id:`loop-animation`,checked:H,onChange:e=>se?.(e.target.checked),disabled:Y||!X?.supportsLoop,title:X?.supportsLoop?void 0:`Looping is only supported for animated image formats (GIF, aPNG).`}),(0,T.jsx)(`label`,{htmlFor:`loop-animation`,title:X?.supportsLoop?void 0:`Looping is only supported for animated image formats (GIF, aPNG).`,children:`Loop Animation`})]})}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`resolution`,children:`Resolution`}),(0,T.jsxs)(`select`,{id:`resolution`,value:L.isDimensionsDetected?m:`1080p`,onChange:e=>g(e.target.value),disabled:Y||!L.isDimensionsDetected,children:[(0,T.jsx)(`option`,{value:`original`,children:`Original Size`}),(0,T.jsx)(`option`,{value:`720p`,children:`720p (Fit)`}),(0,T.jsx)(`option`,{value:`1080p`,children:`1080p (Fit)`})]}),J&&L.isDimensionsDetected&&Q&&(0,T.jsxs)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":Y,children:[`Target resolution: `,Q.width,` x`,` `,Q.height,` px`]}),J&&!L.isDimensionsDetected&&(0,T.jsx)(`p`,{className:`hint-text`,"aria-disabled":Y||!L.isDimensionsDetected,children:`Warning: Could not detect input dimensions. Defaulting to 1080p.`})]}),m===`original`&&(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsxs)(`label`,{htmlFor:`scale`,children:[`Scale (`,v,`x)`]}),(0,T.jsx)(`input`,{type:`range`,id:`scale`,min:`1`,max:`4`,step:`0.5`,value:v,onChange:e=>b(parseFloat(e.target.value)),disabled:Y})]}),(0,T.jsxs)(`div`,{className:`grid-3`,children:[(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsxs)(`div`,{className:`duration-label-wrapper`,children:[(0,T.jsx)(`label`,{htmlFor:`duration`,children:`Dur. (s)`}),U!==void 0&&U>0&&U!==a&&(0,T.jsx)(`button`,{type:`button`,className:`reset-duration-btn`,onClick:()=>c(U),disabled:Y,title:`Reset to detected duration (${U}s)`,children:`↺ Reset`})]}),(0,T.jsx)(`input`,{type:`number`,id:`duration`,className:a>300?`input-warning`:``,value:isNaN(a)?``:a,onChange:e=>{let t=parseFloat(e.target.value);c(isNaN(t)?0:t)},min:.1,step:.1,disabled:Y}),a>300&&(0,T.jsx)(`span`,{className:`duration-warning-text`,role:`status`,title:`Duration exceeds 5 minutes (300s). Rendering may take significant time.`,children:`⚠️ Long duration`})]}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`hold`,children:`Hold (s)`}),(0,T.jsx)(`input`,{type:`number`,id:`hold`,value:isNaN(u)?``:u,onChange:e=>{let t=parseFloat(e.target.value);d(isNaN(t)?0:t)},min:0,step:.5,disabled:Y})]}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`fps`,children:`FPS`}),(0,T.jsx)(`input`,{type:`number`,id:`fps`,value:isNaN(f)?``:f,onChange:e=>{let t=parseInt(e.target.value,10);p(isNaN(t)?0:t)},min:1,max:60,disabled:Y})]})]})]}),(0,T.jsxs)(`section`,{className:`config-section ${Y?`is-locked`:``}`,"aria-disabled":Y,children:[(0,T.jsx)(h,{as:`h2`,"aria-disabled":Y,children:`3. Canvas`}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,T.jsx)(`input`,{type:`checkbox`,id:`transparent`,checked:O,onChange:e=>k(e.target.checked),disabled:Y||!y(E)}),(0,T.jsx)(`label`,{htmlFor:`transparent`,children:`Transparent Background`})]}),!y(E)&&(0,T.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":Y,children:`Transparency only supported for formats with alpha channel support.`})]}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`bg-color`,children:`Background`}),(0,T.jsxs)(`div`,{className:`color-picker-wrapper`,children:[(0,T.jsx)(`input`,{type:`color`,id:`bg-color`,value:x,onChange:e=>C(e.target.value),disabled:Y||O&&!X?.needsColorKeying}),(0,T.jsx)(`input`,{type:`text`,value:x,onChange:e=>C(e.target.value),disabled:Y||O&&!X?.needsColorKeying,className:`color-text-input`,"aria-label":`Background color hex code`})]})]}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`capture-method`,children:`Capture Method`}),(0,T.jsxs)(`select`,{id:`capture-method`,value:A,onChange:e=>j(e.target.value),disabled:Y||!Z,children:[(0,T.jsx)(`option`,{value:`optimal`,title:`Bakes key animation properties into frames for faster rendering.`,children:`Optimal (Fast)`}),(0,T.jsx)(`option`,{value:`high-fidelity`,title:`Bakes all computed SVG and CSS properties into frames for maximum accuracy.`,children:`High Fidelity (Slow)`})]}),(0,T.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":Y||!Z,children:Z?A===`optimal`?`Optimal (Fast): Bakes key animation properties into frames. Faster export for standard SVGs.`:`High Fidelity (Slow): Bakes all computed SVG and CSS properties into frames for maximum visual accuracy.`:`Capture Method only applies to SVG inputs.`})]})]}),(0,T.jsxs)(`section`,{className:`config-section ${Y?`is-locked`:``}`,"aria-disabled":Y,children:[(0,T.jsx)(h,{as:`h2`,"aria-disabled":Y,children:`4. Metadata`}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`meta-title`,children:`Title`}),(0,T.jsx)(`input`,{type:`text`,id:`meta-title`,value:B.title||``,onChange:e=>V({...B,title:e.target.value}),disabled:Y||!X?.supportsMetadata,placeholder:`Video title`})]}),(0,T.jsxs)(`div`,{className:`input-group`,children:[(0,T.jsx)(`label`,{htmlFor:`meta-comment`,children:`Comment`}),(0,T.jsx)(`textarea`,{id:`meta-comment`,value:B.comment||``,onChange:e=>V({...B,comment:e.target.value}),disabled:Y||!X?.supportsMetadata,placeholder:`Additional notes`,rows:2,className:`textarea-input`})]})]})]}),(0,T.jsxs)(`div`,{className:`render-actions`,children:[I&&(0,T.jsx)(`p`,{className:`validation-error`,role:`alert`,children:I}),(0,T.jsx)(i,{variant:`primary`,onClick:F,disabled:!J||q||!!I,children:P.isRendering?`Processing...`:`Export ${E.toUpperCase()}`})]})]})},E.__docgenInfo={description:``,methods:[],displayName:`ConfigPanel`,props:{inputSource:{required:!0,tsType:{name:`union`,raw:`InputSource | null`,elements:[{name:`InputSource`},{name:`null`}]},description:``},onInputSourceChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(
  source: InputSource,
  fileName: string,
  method: 'file-picker' | 'drag-and-drop'
) => void`,signature:{arguments:[{type:{name:`InputSource`},name:`source`},{type:{name:`string`},name:`fileName`},{type:{name:`union`,raw:`'file-picker' | 'drag-and-drop'`,elements:[{name:`literal`,value:`'file-picker'`},{name:`literal`,value:`'drag-and-drop'`}]},name:`method`}],return:{name:`void`}}},description:``},fileName:{required:!0,tsType:{name:`string`},description:``},onFileNameChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(name: string) => void`,signature:{arguments:[{type:{name:`string`},name:`name`}],return:{name:`void`}}},description:``},duration:{required:!0,tsType:{name:`number`},description:``},onDurationChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: number) => void`,signature:{arguments:[{type:{name:`number`},name:`d`}],return:{name:`void`}}},description:``},hold:{required:!0,tsType:{name:`number`},description:``},onHoldChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(h: number) => void`,signature:{arguments:[{type:{name:`number`},name:`h`}],return:{name:`void`}}},description:``},fps:{required:!0,tsType:{name:`number`},description:``},onFpsChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: number) => void`,signature:{arguments:[{type:{name:`number`},name:`f`}],return:{name:`void`}}},description:``},preset:{required:!0,tsType:{name:`union`,raw:`'original' | '720p' | '1080p'`,elements:[{name:`literal`,value:`'original'`},{name:`literal`,value:`'720p'`},{name:`literal`,value:`'1080p'`}]},description:``},onPresetChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(p: ResolutionPreset) => void`,signature:{arguments:[{type:{name:`union`,raw:`'original' | '720p' | '1080p'`,elements:[{name:`literal`,value:`'original'`},{name:`literal`,value:`'720p'`},{name:`literal`,value:`'1080p'`}]},name:`p`}],return:{name:`void`}}},description:``},scale:{required:!0,tsType:{name:`number`},description:``},onScaleChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(s: number) => void`,signature:{arguments:[{type:{name:`number`},name:`s`}],return:{name:`void`}}},description:``},backgroundColor:{required:!0,tsType:{name:`string`},description:``},onBackgroundColorChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(c: string) => void`,signature:{arguments:[{type:{name:`string`},name:`c`}],return:{name:`void`}}},description:``},format:{required:!0,tsType:{name:`string`},description:``},onFormatChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: string) => void`,signature:{arguments:[{type:{name:`string`},name:`f`}],return:{name:`void`}}},description:``},isTransparent:{required:!0,tsType:{name:`boolean`},description:``},onIsTransparentChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(t: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`t`}],return:{name:`void`}}},description:``},captureMethod:{required:!0,tsType:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},description:``},onCaptureMethodChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: 'optimal' | 'high-fidelity') => void`,signature:{arguments:[{type:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},name:`m`}],return:{name:`void`}}},description:``},isDragging:{required:!0,tsType:{name:`boolean`},description:``},onIsDraggingChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`d`}],return:{name:`void`}}},description:``},state:{required:!0,tsType:{name:`RenderState`},description:``},onStartRender:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},validationError:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},originalDim:{required:!0,tsType:{name:`signature`,type:`object`,raw:`{
  width?: number;
  height?: number;
  isDimensionsDetected: boolean;
}`,signature:{properties:[{key:`width`,value:{name:`number`,required:!1}},{key:`height`,value:{name:`number`,required:!1}},{key:`isDimensionsDetected`,value:{name:`boolean`,required:!0}}]}},description:``},targetDim:{required:!1,tsType:{name:`signature`,type:`object`,raw:`{ width: number; height: number }`,signature:{properties:[{key:`width`,value:{name:`number`,required:!0}},{key:`height`,value:{name:`number`,required:!0}}]}},description:``},renderedUrl:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},metadata:{required:!0,tsType:{name:`VideoMetadata`},description:``},onMetadataChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: VideoMetadata) => void`,signature:{arguments:[{type:{name:`VideoMetadata`},name:`m`}],return:{name:`void`}}},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``,defaultValue:{value:`true`,computed:!1}},onLoopChange:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(loop: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`loop`}],return:{name:`void`}}},description:``},detectedDuration:{required:!1,tsType:{name:`number`},description:``},onOpenSamples:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onClearSvg:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onUploadError:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(error: string | null) => void`,signature:{arguments:[{type:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},name:`error`}],return:{name:`void`}}},description:``}}}})))()}var O,k,A,j,M,N,P,F,I,L,R,z,B,V;function H(){return(H=e((()=>{D(),O=t(),k={formatId:`svg`,data:`<svg></svg>`,fileName:`animation.svg`},A={title:`Components/ConfigPanel`,component:E,args:{inputSource:null,onInputSourceChange:(e,t)=>console.log(`Input source change`,t),fileName:`animation.mp4`,onFileNameChange:e=>console.log(`File name change`,e),duration:5,onDurationChange:e=>console.log(`Duration change`,e),hold:0,onHoldChange:e=>console.log(`Hold change`,e),fps:60,onFpsChange:e=>console.log(`FPS change`,e),preset:`original`,onPresetChange:e=>console.log(`Preset change`,e),scale:1,onScaleChange:e=>console.log(`Scale change`,e),backgroundColor:`#ffffff`,onBackgroundColorChange:e=>console.log(`Background color change`,e),format:`mp4`,onFormatChange:e=>console.log(`Format change`,e),isTransparent:!1,onIsTransparentChange:e=>console.log(`Is transparent change`,e),captureMethod:`optimal`,onCaptureMethodChange:e=>console.log(`Capture method change`,e),isDragging:!1,onIsDraggingChange:e=>console.log(`Is dragging change`,e),state:{isRendering:!1,status:`Idle`,progress:0},onStartRender:()=>console.log(`Start render`),originalDim:{isDimensionsDetected:!1},renderedUrl:null,metadata:{title:``,comment:``},onMetadataChange:e=>console.log(`Metadata change`,e),loop:!0,onLoopChange:e=>console.log(`Loop change`,e),detectedDuration:5},decorators:[e=>(0,O.jsx)(`div`,{className:`story-wrapper`,children:(0,O.jsx)(e,{})})]},j={},M={args:{inputSource:k,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},N={args:{inputSource:k,format:`webm`,isTransparent:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},P={args:{inputSource:k,format:`mp4`,isTransparent:!1,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},F={args:{state:{isRendering:!0,status:`Processing...`,progress:45},inputSource:k,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},I={args:{inputSource:k,originalDim:{isDimensionsDetected:!1}}},L={args:{inputSource:k,format:`gif`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},R={args:{inputSource:k,format:`mp4`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},z={args:{inputSource:k,duration:350,detectedDuration:350,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},B={args:{inputSource:k,duration:10,detectedDuration:3.5,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},V=[`Default`,`WithSvg`,`TransparentEnabled`,`TransparentDisabled`,`Rendering`,`WithError`,`LoopSupportedAnimated`,`LoopDisabledVideo`,`WithDurationWarning`,`WithCustomDuration`],j.parameters={...j.parameters,docs:{...j.parameters?.docs,source:{originalSource:`{}`,...j.parameters?.docs?.source}}},M.parameters={...M.parameters,docs:{...M.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...M.parameters?.docs?.source}}},N.parameters={...N.parameters,docs:{...N.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'webm',
    isTransparent: true,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...N.parameters?.docs?.source}}},P.parameters={...P.parameters,docs:{...P.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'mp4',
    isTransparent: false,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...P.parameters?.docs?.source}}},F.parameters={...F.parameters,docs:{...F.parameters?.docs,source:{originalSource:`{
  args: {
    state: {
      isRendering: true,
      status: 'Processing...',
      progress: 45
    },
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...F.parameters?.docs?.source}}},I.parameters={...I.parameters,docs:{...I.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      isDimensionsDetected: false
    }
  }
}`,...I.parameters?.docs?.source}}},L.parameters={...L.parameters,docs:{...L.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'gif',
    loop: true,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...L.parameters?.docs?.source}}},R.parameters={...R.parameters,docs:{...R.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'mp4',
    loop: true,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...R.parameters?.docs?.source}}},z.parameters={...z.parameters,docs:{...z.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    duration: 350,
    detectedDuration: 350,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...z.parameters?.docs?.source}}},B.parameters={...B.parameters,docs:{...B.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    duration: 10,
    detectedDuration: 3.5,
    originalDim: {
      width: 1920,
      height: 1080,
      isDimensionsDetected: true
    },
    targetDim: {
      width: 1920,
      height: 1080
    }
  }
}`,...B.parameters?.docs?.source}}}})))()}H();export{j as Default,R as LoopDisabledVideo,L as LoopSupportedAnimated,F as Rendering,P as TransparentDisabled,N as TransparentEnabled,B as WithCustomDuration,z as WithDurationWarning,I as WithError,M as WithSvg,V as __namedExportsOrder,A as default};