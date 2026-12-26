import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,et as n}from"./iframe-IZFT9vtv.js";import{n as r,t as i}from"./Button-DVRmvHfO.js";import{A as a,O as ee,v as te}from"./fa-DRlhb-Mz.js";import{a as o,c as s,n as ne,o as re,r as c,s as ie,t as l}from"./discoverFormats-CSvK0GNN.js";import{n as ae,o as u,s as d}from"./dimensionUtils-DqZ0jyom.js";import{a as f,c as p,o as oe,r as se,s as ce,t as le,u as ue}from"./inputFiles-vMbLGvK5.js";import{n as de,t as fe}from"./Dropzone-CF8nb70-.js";import{n as m,t as h}from"./StickyHeader-BY_8j5Bq.js";function g(){return(g=e((()=>{u(),c(),s()})))()}var pe;function _(){return(_=e((()=>{n(),s(),c(),p(),f(),u(),g(),pe=d})))()}function me(e,t=!0){let[n,r]=(0,v.useState)([]),i=e?.width,a=e?.height;return(0,v.useEffect)(()=>{if(!t)return;let e=!1;return l(i&&a&&i>0&&a>0?{width:i,height:a}:void 0).then(t=>{e||r(t)}),()=>{e=!0}},[t,i,a]),n}var v;function y(){return(y=e((()=>{v=n(),c()})))()}var b,x;function S(){return(S=e((()=>{b=t(),x=({formats:e,value:t,onChange:n,disabled:r})=>{let i=e.some(e=>e.isSupported===!1);return(0,b.jsxs)(`div`,{className:`input-group`,children:[(0,b.jsx)(`label`,{htmlFor:`format`,children:`Output Format`}),(0,b.jsxs)(`select`,{id:`format`,value:t,onChange:e=>n(e.target.value),disabled:r||e.length===0,children:[(0,b.jsx)(`optgroup`,{label:`Supports Alpha`,children:e.filter(e=>e.supportsAlpha).map(e=>(0,b.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))}),(0,b.jsx)(`optgroup`,{label:`Standard`,children:e.filter(e=>!e.supportsAlpha).map(e=>(0,b.jsx)(`option`,{value:e.id,disabled:e.isSupported===!1,children:e.label},e.id))})]}),i&&(0,b.jsx)(`p`,{className:`hint-text hint-text--info`,children:`Some formats are disabled because they are not supported by your browser.`})]})},x.__docgenInfo={description:``,methods:[],displayName:`FormatSelector`,props:{formats:{required:!0,tsType:{name:`Array`,elements:[{name:`DiscoveredVideoFormat`}],raw:`DiscoveredVideoFormat[]`},description:``},value:{required:!0,tsType:{name:`string`},description:``},onChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(formatId: string) => void`,signature:{arguments:[{type:{name:`string`},name:`formatId`}],return:{name:`void`}}},description:``},disabled:{required:!1,tsType:{name:`boolean`},description:``}}}})))()}var C,w,T;function E(){return(E=e((()=>{C=n(),_(),y(),c(),o(),de(),p(),u(),f(),r(),S(),a(),m(),w=t(),T=({inputSource:e,onInputSourceChange:t,fileName:n,onFileNameChange:r,duration:a,onDurationChange:o,hold:s,onHoldChange:c,fps:l,onFpsChange:u,preset:d,onPresetChange:f,scale:p,onScaleChange:de,backgroundColor:m,onBackgroundColorChange:g,format:_,onFormatChange:v,quality:y,onQualityChange:b,isTransparent:S,onIsTransparentChange:T,captureMethod:E,onCaptureMethodChange:D,isDragging:O,onIsDraggingChange:k,state:A,onStartRender:j,validationError:M,originalDim:N,targetDim:P,renderedUrl:F,metadata:I,onMetadataChange:L,loop:R=!0,onLoopChange:z,detectedDuration:B,onOpenSamples:V,onClearSvg:he,onUploadError:ge,sourceWarnings:H,discoveredFormats:_e})=>{let ve=(0,C.useRef)([]),U=A.isRendering||!!F,W=!!e,G=U||!W,K=(0,C.useMemo)(()=>e?ue.get(e.formatId)?.capability:void 0,[e])?.supportsCaptureMethod??!0,q=N.isDimensionsDetected?d:ae,J=(0,C.useMemo)(()=>P||(N.width&&N.height&&N.width>0&&N.height>0?pe(N.width,N.height,{preset:q,scale:p}):null),[P,N.width,N.height,q,p]),ye=me(J,!_e),Y=_e??ye,X=(0,C.useMemo)(()=>Y.find(e=>e.id===_),[Y,_]),Z=(0,C.useMemo)(()=>X??ne(_),[X,_]),be=X?.supportsAlpha??!1,xe=!!(S&&Z?.needsColorKeying),Q=G||S&&!Z?.needsColorKeying,Se=xe?`Edge Matte Color: semi-transparent pixels blend against this color when using binary color-keyed transparency.`:S?`Disabled when Transparent Background is active for alpha-capable formats.`:`Solid canvas background color behind the animation.`,Ce=Z?.supportsLoop?void 0:`Looping is only supported for animated image formats (WebP, aPNG, GIF).`,we=(e,n)=>{let r=le(e);if(!r)return;let i=se(r);if(typeof e.size==`number`&&e.size>i){ge?.(`${r.capability.label} file "${e.name}" (${Math.round(e.size/1048576)} MiB) exceeds maximum supported size (${Math.round(i/1048576)} MiB).`);return}let a=new FileReader;a.onload=i=>{let a=i.target?.result;if(a==null)return;if(!r.capability.isBinary&&typeof a==`string`&&oe(a)){ge?.(`File "${e.name}" contains binary archive bytes under a text extension. Keep the original .lottie or .tgs extension.`);return}let ee=r.getBaseName(e.name),te=Z?.extension??`.webm`;t({formatId:r.capability.id,data:a,fileName:e.name},`${ee}${te}`,n)},r.capability.isBinary?a.readAsArrayBuffer(e):a.readAsText(e)},Te=e=>{e.target.files?.[0]&&we(e.target.files[0],`file-picker`),e.target.value=``},Ee=e=>{e.preventDefault(),e.stopPropagation(),k(!1);let t=e.dataTransfer.files?.[0];t&&ce(t)&&we(t,`drag-and-drop`)},$=(0,C.useCallback)(e=>{let t=ve.current.find(t=>t.id===e),i=t??ne(e);v(e),i&&r(n.replace(/\.[^/.]+$/,i.extension)),t&&!t.supportsAlpha&&T(!1)},[n,r,v,T]);return(0,C.useEffect)(()=>{ve.current=Y;let e=Y.find(e=>e.id===_);if(e){if(!e.isSupported){let e=Y.find(e=>e.isSupported);if(e){$(e.id);return}}!e.supportsAlpha&&S&&T(!1)}},[Y,_,$,S,T]),(0,w.jsxs)(`aside`,{className:`config-panel`,children:[(0,w.jsxs)(`div`,{className:`config-content`,tabIndex:0,"aria-label":`Configuration sections`,children:[(0,w.jsxs)(`section`,{id:`studio-source`,className:`config-section ${U?`is-locked`:``}`,"aria-disabled":U,children:[(0,w.jsx)(h,{as:`h2`,"aria-disabled":U,children:`1. Source`}),(0,w.jsx)(fe,{inputSource:e,isDragging:O,setIsDragging:k,onFileChange:Te,onDrop:Ee,disabled:U}),(0,w.jsxs)(`div`,{className:`source-actions`,children:[V&&(0,w.jsxs)(i,{variant:`secondary`,className:`source-action-btn`,onClick:V,disabled:U,type:`button`,"aria-label":`Browse sample animations`,children:[(0,w.jsx)(te,{size:12,className:`btn-icon`}),` Browse Samples`]}),he&&(0,w.jsxs)(i,{variant:`secondary`,className:`source-action-btn source-action-btn--clear`,onClick:he,disabled:!W||U,type:`button`,"aria-label":`Clear active animation and return to home screen`,children:[(0,w.jsx)(ee,{size:12,className:`btn-icon`}),` Clear File`]})]}),H&&H.length>0&&(0,w.jsxs)(`div`,{className:`source-warnings`,role:`status`,children:[(0,w.jsx)(`p`,{className:`source-warnings-title`,children:`Capture notices`}),(0,w.jsx)(`ul`,{className:`source-warnings-list`,children:H.map((e,t)=>(0,w.jsx)(`li`,{children:e},`warning-${t}`))})]})]}),(0,w.jsxs)(`section`,{className:`config-section ${G?`is-locked`:``}`,"aria-disabled":G,children:[(0,w.jsx)(h,{as:`h2`,"aria-disabled":G,children:`2. Format`}),(0,w.jsx)(x,{formats:Y,value:_,onChange:$,disabled:G}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`quality`,children:`Quality`}),(0,w.jsxs)(`select`,{id:`quality`,value:ie(y),onChange:e=>{let t=e.target.value;re(t)&&b(t)},disabled:G,children:[(0,w.jsx)(`option`,{value:`low`,children:`Low`}),(0,w.jsx)(`option`,{value:`medium`,children:`Medium`}),(0,w.jsx)(`option`,{value:`high`,children:`High (Default)`}),(0,w.jsx)(`option`,{value:`very-high`,children:`Very High`})]}),(0,w.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":G,children:`High (Default) balances visual fidelity and file size; Very High uses maximum palette/lossless aPNG or peak bitrate.`})]}),(0,w.jsx)(`div`,{className:`input-group`,children:(0,w.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,w.jsx)(`input`,{type:`checkbox`,id:`loop-animation`,checked:R,onChange:e=>z?.(e.target.checked),disabled:G||!Z?.supportsLoop,title:Ce}),(0,w.jsx)(`label`,{htmlFor:`loop-animation`,title:Ce,children:`Loop Animation`})]})}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`resolution`,children:`Resolution`}),(0,w.jsxs)(`select`,{id:`resolution`,value:q,onChange:e=>f(e.target.value),disabled:G||!N.isDimensionsDetected,children:[(0,w.jsx)(`option`,{value:`original`,children:`Original Size`}),(0,w.jsx)(`option`,{value:`720p`,children:`720p (Fit)`}),(0,w.jsx)(`option`,{value:`1080p`,children:`1080p (Fit)`})]}),W&&N.isDimensionsDetected&&J&&(0,w.jsxs)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":G,children:[`Target resolution: `,J.width,` x`,` `,J.height,` px`]}),W&&!N.isDimensionsDetected&&(0,w.jsxs)(`p`,{className:`hint-text`,"aria-disabled":G||!N.isDimensionsDetected,children:[`Warning: Could not detect input dimensions. Defaulting to`,` `,`720p`,`.`]})]}),q===`original`&&(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsxs)(`label`,{htmlFor:`scale`,children:[`Scale (`,p,`x)`]}),(0,w.jsx)(`input`,{type:`range`,id:`scale`,min:`1`,max:`4`,step:`0.5`,value:p,onChange:e=>de(parseFloat(e.target.value)),disabled:G})]}),(0,w.jsxs)(`div`,{className:`grid-3`,children:[(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsxs)(`div`,{className:`duration-label-wrapper`,children:[(0,w.jsx)(`label`,{htmlFor:`duration`,children:`Dur. (s)`}),B!==void 0&&B>0&&B!==a&&(0,w.jsx)(`button`,{type:`button`,className:`reset-duration-btn`,onClick:()=>o(B),disabled:G,title:`Reset to detected duration (${B}s)`,children:`↺ Reset`})]}),(0,w.jsx)(`input`,{type:`number`,id:`duration`,className:a>300?`input-warning`:``,value:isNaN(a)?``:a,onChange:e=>{let t=parseFloat(e.target.value);o(isNaN(t)?0:t)},min:.1,step:.1,disabled:G}),a>300&&(0,w.jsx)(`span`,{className:`duration-warning-text`,role:`status`,title:`Duration exceeds 5 minutes (300s). Rendering may take significant time.`,children:`⚠️ Long duration`})]}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`hold`,children:`Hold (s)`}),(0,w.jsx)(`input`,{type:`number`,id:`hold`,value:isNaN(s)?``:s,onChange:e=>{let t=parseFloat(e.target.value);c(isNaN(t)?0:t)},min:0,step:.5,disabled:G})]}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`fps`,children:`FPS`}),(0,w.jsx)(`input`,{type:`number`,id:`fps`,value:isNaN(l)?``:l,onChange:e=>{let t=parseInt(e.target.value,10);u(isNaN(t)?0:t)},min:1,max:240,disabled:G})]})]})]}),(0,w.jsxs)(`section`,{className:`config-section ${G?`is-locked`:``}`,"aria-disabled":G,children:[(0,w.jsx)(h,{as:`h2`,"aria-disabled":G,children:`3. Canvas`}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsxs)(`div`,{className:`checkbox-wrapper`,children:[(0,w.jsx)(`input`,{type:`checkbox`,id:`transparent`,checked:S,onChange:e=>T(e.target.checked),disabled:G||!be}),(0,w.jsx)(`label`,{htmlFor:`transparent`,children:`Transparent Background`})]}),!be&&(0,w.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":G,children:`Transparency only supported for formats with alpha channel support.`})]}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`bg-color`,children:xe?`Edge Matte Color`:`Background`}),(0,w.jsxs)(`div`,{className:`color-picker-wrapper`,children:[(0,w.jsx)(`input`,{type:`color`,id:`bg-color`,value:m,onChange:e=>g(e.target.value),disabled:Q}),(0,w.jsx)(`input`,{type:`text`,value:m,onChange:e=>g(e.target.value),disabled:Q,className:`color-text-input`,"aria-label":`Background color hex code`})]}),(0,w.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":Q,children:Se})]}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`capture-method`,children:`Capture Method`}),(0,w.jsxs)(`select`,{id:`capture-method`,value:E,onChange:e=>D(e.target.value),disabled:G||!K,children:[(0,w.jsx)(`option`,{value:`optimal`,title:`Bakes key animation properties into frames for faster rendering.`,children:`Optimal (Fast)`}),(0,w.jsx)(`option`,{value:`high-fidelity`,title:`Bakes all computed SVG and CSS properties into frames for maximum accuracy.`,children:`High Fidelity (Slow)`})]}),(0,w.jsx)(`p`,{className:`hint-text hint-text--info`,"aria-disabled":G||!K,children:K?E===`optimal`?`Optimal (Fast): Bakes key animation properties into frames. Faster export for standard SVGs.`:`High Fidelity (Slow): Bakes all computed SVG and CSS properties into frames for maximum visual accuracy.`:`Capture Method only applies to SVG inputs.`})]})]}),(0,w.jsxs)(`section`,{className:`config-section ${G?`is-locked`:``}`,"aria-disabled":G,children:[(0,w.jsx)(h,{as:`h2`,"aria-disabled":G,children:`4. Metadata`}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`meta-title`,children:`Title`}),(0,w.jsx)(`input`,{type:`text`,id:`meta-title`,value:I.title||``,onChange:e=>L({...I,title:e.target.value}),disabled:G||!Z?.supportsMetadata,placeholder:`Video title`})]}),(0,w.jsxs)(`div`,{className:`input-group`,children:[(0,w.jsx)(`label`,{htmlFor:`meta-comment`,children:`Comment`}),(0,w.jsx)(`textarea`,{id:`meta-comment`,value:I.comment||``,onChange:e=>L({...I,comment:e.target.value}),disabled:G||!Z?.supportsMetadata,placeholder:`Additional notes`,rows:2,className:`textarea-input`})]})]})]}),(0,w.jsxs)(`div`,{className:`render-actions`,children:[M&&(0,w.jsx)(`p`,{className:`validation-error`,role:`alert`,children:M}),(0,w.jsx)(i,{variant:`primary`,onClick:j,disabled:!W||U||!!M,children:A.isRendering?`Processing...`:`Export ${_.toUpperCase()}`})]})]})},T.__docgenInfo={description:``,methods:[],displayName:`ConfigPanel`,props:{inputSource:{required:!0,tsType:{name:`union`,raw:`InputSource | null`,elements:[{name:`InputSource`},{name:`null`}]},description:``},onInputSourceChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(
  source: InputSource,
  fileName: string,
  method: 'file-picker' | 'drag-and-drop'
) => void`,signature:{arguments:[{type:{name:`InputSource`},name:`source`},{type:{name:`string`},name:`fileName`},{type:{name:`union`,raw:`'file-picker' | 'drag-and-drop'`,elements:[{name:`literal`,value:`'file-picker'`},{name:`literal`,value:`'drag-and-drop'`}]},name:`method`}],return:{name:`void`}}},description:``},fileName:{required:!0,tsType:{name:`string`},description:``},onFileNameChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(name: string) => void`,signature:{arguments:[{type:{name:`string`},name:`name`}],return:{name:`void`}}},description:``},duration:{required:!0,tsType:{name:`number`},description:``},onDurationChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: number) => void`,signature:{arguments:[{type:{name:`number`},name:`d`}],return:{name:`void`}}},description:``},hold:{required:!0,tsType:{name:`number`},description:``},onHoldChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(h: number) => void`,signature:{arguments:[{type:{name:`number`},name:`h`}],return:{name:`void`}}},description:``},fps:{required:!0,tsType:{name:`number`},description:``},onFpsChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: number) => void`,signature:{arguments:[{type:{name:`number`},name:`f`}],return:{name:`void`}}},description:``},preset:{required:!0,tsType:{name:`ResolutionPreset`},description:``},onPresetChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(p: ResolutionPreset) => void`,signature:{arguments:[{type:{name:`ResolutionPreset`},name:`p`}],return:{name:`void`}}},description:``},scale:{required:!0,tsType:{name:`number`},description:``},onScaleChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(s: number) => void`,signature:{arguments:[{type:{name:`number`},name:`s`}],return:{name:`void`}}},description:``},backgroundColor:{required:!0,tsType:{name:`string`},description:``},onBackgroundColorChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(c: string) => void`,signature:{arguments:[{type:{name:`string`},name:`c`}],return:{name:`void`}}},description:``},format:{required:!0,tsType:{name:`string`},description:``},onFormatChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(f: string) => void`,signature:{arguments:[{type:{name:`string`},name:`f`}],return:{name:`void`}}},description:``},quality:{required:!0,tsType:{name:`unknown[number]`,raw:`(typeof VIDEO_QUALITY_PRESETS)[number]`},description:``},onQualityChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(q: VideoQualityPreset) => void`,signature:{arguments:[{type:{name:`unknown[number]`,raw:`(typeof VIDEO_QUALITY_PRESETS)[number]`},name:`q`}],return:{name:`void`}}},description:``},isTransparent:{required:!0,tsType:{name:`boolean`},description:``},onIsTransparentChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(t: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`t`}],return:{name:`void`}}},description:``},captureMethod:{required:!0,tsType:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},description:``},onCaptureMethodChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: 'optimal' | 'high-fidelity') => void`,signature:{arguments:[{type:{name:`union`,raw:`'optimal' | 'high-fidelity'`,elements:[{name:`literal`,value:`'optimal'`},{name:`literal`,value:`'high-fidelity'`}]},name:`m`}],return:{name:`void`}}},description:``},isDragging:{required:!0,tsType:{name:`boolean`},description:``},onIsDraggingChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(d: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`d`}],return:{name:`void`}}},description:``},state:{required:!0,tsType:{name:`RenderState`},description:``},onStartRender:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},validationError:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},originalDim:{required:!0,tsType:{name:`signature`,type:`object`,raw:`{
  width?: number;
  height?: number;
  isDimensionsDetected: boolean;
}`,signature:{properties:[{key:`width`,value:{name:`number`,required:!1}},{key:`height`,value:{name:`number`,required:!1}},{key:`isDimensionsDetected`,value:{name:`boolean`,required:!0}}]}},description:``},targetDim:{required:!1,tsType:{name:`signature`,type:`object`,raw:`{ width: number; height: number }`,signature:{properties:[{key:`width`,value:{name:`number`,required:!0}},{key:`height`,value:{name:`number`,required:!0}}]}},description:``},renderedUrl:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},metadata:{required:!0,tsType:{name:`VideoMetadata`},description:``},onMetadataChange:{required:!0,tsType:{name:`signature`,type:`function`,raw:`(m: VideoMetadata) => void`,signature:{arguments:[{type:{name:`VideoMetadata`},name:`m`}],return:{name:`void`}}},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``,defaultValue:{value:`true`,computed:!1}},onLoopChange:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(loop: boolean) => void`,signature:{arguments:[{type:{name:`boolean`},name:`loop`}],return:{name:`void`}}},description:``},detectedDuration:{required:!1,tsType:{name:`number`},description:``},onOpenSamples:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onClearSvg:{required:!1,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onUploadError:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(error: string | null) => void`,signature:{arguments:[{type:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},name:`error`}],return:{name:`void`}}},description:``},sourceWarnings:{required:!1,tsType:{name:`unknown`},description:``},discoveredFormats:{required:!1,tsType:{name:`Array`,elements:[{name:`DiscoveredVideoFormat`}],raw:`DiscoveredVideoFormat[]`},description:``}}}})))()}var D,O,k,A,j,M,N,P,F,I,L,R,z,B;function V(){return(V=e((()=>{E(),D=t(),O={formatId:`svg`,data:`<svg></svg>`,fileName:`animation.svg`},k={title:`Components/ConfigPanel`,component:T,args:{inputSource:null,onInputSourceChange:(e,t)=>console.log(`Input source change`,t),fileName:`animation.webm`,onFileNameChange:e=>console.log(`File name change`,e),duration:5,onDurationChange:e=>console.log(`Duration change`,e),hold:0,onHoldChange:e=>console.log(`Hold change`,e),fps:60,onFpsChange:e=>console.log(`FPS change`,e),preset:`original`,onPresetChange:e=>console.log(`Preset change`,e),scale:1,onScaleChange:e=>console.log(`Scale change`,e),backgroundColor:`#ffffff`,onBackgroundColorChange:e=>console.log(`Background color change`,e),format:`webm`,onFormatChange:e=>console.log(`Format change`,e),quality:`high`,onQualityChange:e=>console.log(`Quality change`,e),isTransparent:!1,onIsTransparentChange:e=>console.log(`Is transparent change`,e),captureMethod:`optimal`,onCaptureMethodChange:e=>console.log(`Capture method change`,e),isDragging:!1,onIsDraggingChange:e=>console.log(`Is dragging change`,e),state:{isRendering:!1,status:`Idle`,progress:0},onStartRender:()=>console.log(`Start render`),originalDim:{isDimensionsDetected:!1},renderedUrl:null,metadata:{title:``,comment:``},onMetadataChange:e=>console.log(`Metadata change`,e),loop:!0,onLoopChange:e=>console.log(`Loop change`,e),detectedDuration:5},decorators:[e=>(0,D.jsx)(`div`,{className:`story-wrapper`,children:(0,D.jsx)(e,{})})]},A={},j={args:{inputSource:O,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},M={args:{inputSource:O,format:`webm`,isTransparent:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},N={args:{inputSource:O,format:`mp4`,isTransparent:!1,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},P={args:{state:{isRendering:!0,status:`Processing...`,progress:45},inputSource:O,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},F={args:{inputSource:O,originalDim:{isDimensionsDetected:!1}}},I={args:{inputSource:O,format:`gif`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},L={args:{inputSource:O,format:`mp4`,loop:!0,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},R={args:{inputSource:O,duration:350,detectedDuration:350,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},z={args:{inputSource:O,duration:10,detectedDuration:3.5,originalDim:{width:1920,height:1080,isDimensionsDetected:!0},targetDim:{width:1920,height:1080}}},B=[`Default`,`WithSvg`,`TransparentEnabled`,`TransparentDisabled`,`Rendering`,`WithError`,`LoopSupportedAnimated`,`LoopDisabledVideo`,`WithDurationWarning`,`WithCustomDuration`],A.parameters={...A.parameters,docs:{...A.parameters?.docs,source:{originalSource:`{}`,...A.parameters?.docs?.source}}},j.parameters={...j.parameters,docs:{...j.parameters?.docs,source:{originalSource:`{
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
}`,...j.parameters?.docs?.source}}},M.parameters={...M.parameters,docs:{...M.parameters?.docs,source:{originalSource:`{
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
}`,...M.parameters?.docs?.source}}},N.parameters={...N.parameters,docs:{...N.parameters?.docs,source:{originalSource:`{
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
}`,...N.parameters?.docs?.source}}},P.parameters={...P.parameters,docs:{...P.parameters?.docs,source:{originalSource:`{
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
}`,...P.parameters?.docs?.source}}},F.parameters={...F.parameters,docs:{...F.parameters?.docs,source:{originalSource:`{
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: {
      isDimensionsDetected: false
    }
  }
}`,...F.parameters?.docs?.source}}},I.parameters={...I.parameters,docs:{...I.parameters?.docs,source:{originalSource:`{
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
}`,...I.parameters?.docs?.source}}},L.parameters={...L.parameters,docs:{...L.parameters?.docs,source:{originalSource:`{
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
}`,...L.parameters?.docs?.source}}},R.parameters={...R.parameters,docs:{...R.parameters?.docs,source:{originalSource:`{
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
}`,...R.parameters?.docs?.source}}},z.parameters={...z.parameters,docs:{...z.parameters?.docs,source:{originalSource:`{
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
}`,...z.parameters?.docs?.source}}}})))()}V();export{A as Default,L as LoopDisabledVideo,I as LoopSupportedAnimated,P as Rendering,N as TransparentDisabled,M as TransparentEnabled,z as WithCustomDuration,R as WithDurationWarning,F as WithError,j as WithSvg,B as __namedExportsOrder,k as default};