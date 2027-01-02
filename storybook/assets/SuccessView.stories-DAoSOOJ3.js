import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,et as n}from"./iframe-DXYrzpIa.js";import{t as r}from"./StarButton-CQpaEH96.js";import{n as i,t as a}from"./Button-CWRG63XH.js";import{f as o,i as s,j as c,k as l,v as u}from"./fa-BRFmz0Mc.js";import{i as d,r as f}from"./discoverFormats-qzWzRnAm.js";import{o as p,s as m}from"./constants-DLgLTYk6.js";import{n as h,t as g}from"./analytics-Dd-rdsPw.js";import{t as _}from"./StarButton-uoVL3vzq.js";var v,y,b;function x(){return(x=e((()=>{v=n(),f(),y=t(),b=({fileName:e,renderedUrl:t,mimeType:n,isTransparent:r,loop:i})=>{let[a,o]=(0,v.useState)(null),s=d(n),c=!s&&a===t;return(0,y.jsx)(`div`,{className:`success-preview ${r?`success-preview--transparent`:``}`.trim(),children:s?(0,y.jsx)(`img`,{src:t,alt:`Rendered animation preview`}):c?(0,y.jsxs)(`div`,{className:`success-preview__fallback`,role:`status`,children:[(0,y.jsx)(`p`,{className:`success-preview__fallback-title`,children:`Browser preview is unavailable for this video format.`}),(0,y.jsxs)(`p`,{className:`success-preview__fallback-text`,children:[(0,y.jsx)(`strong`,{children:e}),` rendered successfully—click`,` `,(0,y.jsx)(`strong`,{children:`Download`}),` to play it in a local media player or video editor.`]})]}):(0,y.jsxs)(`video`,{src:t,controls:!0,autoPlay:!0,loop:i!==!1,preload:`none`,"data-testid":`video-preview`,onError:()=>o(t),children:[(0,y.jsx)(`track`,{kind:`captions`,srcLang:`en`,label:`English`,default:!0}),`Your browser does not support the video tag.`]})})},b.__docgenInfo={description:`Renders the exported image/video preview or a fallback notice when browser playback fails.`,methods:[],displayName:`SuccessPreview`,props:{fileName:{required:!0,tsType:{name:`string`},description:``},renderedUrl:{required:!0,tsType:{name:`string`},description:``},mimeType:{required:!0,tsType:{name:`string`},description:``},isTransparent:{required:!1,tsType:{name:`boolean`},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``}}}})))()}var S,C;function w(){return(w=e((()=>{S=async e=>{let t=await(await fetch(e)).blob();return new Promise((e,n)=>{let r=new FileReader;r.onloadend=()=>e(r.result),r.onerror=n,r.readAsDataURL(t)})},C=async e=>{try{let t=await S(e);return await navigator.clipboard.writeText(t),!0}catch(e){return console.error(`Clipboard copy data-url failed:`,e),!1}}})))()}var T,E,D;function O(){return(O=e((()=>{T=n(),i(),_(),x(),c(),g(),p(),w(),E=t(),D=({fileName:e,fileSize:t,renderedUrl:n,mimeType:i,format:c,inputFormat:d,isTransparent:f,loop:p,onDownload:g,onBack:_,onCopyOverride:v})=>{let[y,x]=(0,T.useState)(`idle`);return(0,E.jsxs)(`div`,{className:`success-card`,children:[(0,E.jsxs)(`header`,{className:`success-header`,children:[(0,E.jsx)(`div`,{className:`success-icon`,"aria-hidden":`true`,children:(0,E.jsx)(s,{})}),(0,E.jsx)(`h3`,{children:`Render Complete`}),(0,E.jsxs)(`p`,{className:`success-meta`,children:[e,` • `,t]})]}),(0,E.jsx)(b,{fileName:e,renderedUrl:n,mimeType:i,isTransparent:f,loop:p}),(0,E.jsxs)(`div`,{className:`success-actions`,children:[(0,E.jsx)(a,{variant:`primary`,onClick:g,children:`Download`}),(0,E.jsxs)(a,{variant:`outline`,onClick:async()=>{x(`idle`);let e=await(v||C)(n);h(`copy-data-url`,{success:e,...c?{format:c}:{},inputFormat:d,...typeof f==`boolean`?{isTransparent:f}:{}}),e?(x(`success`),setTimeout(()=>x(`idle`),2e3)):(x(`error`),setTimeout(()=>x(`idle`),2e3))},className:`copy-button copy-button--${y}`,children:[y===`success`?(0,E.jsx)(s,{className:`icon-success`}):y===`error`?(0,E.jsx)(l,{className:`icon-error`}):(0,E.jsx)(o,{}),`Copy Data URL`]}),(0,E.jsx)(a,{variant:`secondary`,onClick:_,children:`Back to Studio`})]}),(0,E.jsxs)(`div`,{className:`success-support`,children:[(0,E.jsx)(`span`,{className:`success-support__prompt`,children:`Enjoying SVG to Video?`}),(0,E.jsxs)(`div`,{className:`success-support__actions`,children:[(0,E.jsx)(r,{size:`small`,location:`success-view`,celebrate:!0}),(0,E.jsxs)(`a`,{href:m.funding.url,target:`_blank`,rel:`noopener noreferrer`,className:`success-sponsor-btn is-celebrating`,onClick:()=>{h(`click-sponsor`,{location:`success-view`})},children:[(0,E.jsx)(u,{className:`icon-heart`,"aria-hidden":`true`}),(0,E.jsx)(`span`,{children:`Sponsor me on GitHub`})]})]})]})]})},D.__docgenInfo={description:``,methods:[],displayName:`SuccessView`,props:{fileName:{required:!0,tsType:{name:`string`},description:``},fileSize:{required:!0,tsType:{name:`union`,raw:`string | null`,elements:[{name:`string`},{name:`null`}]},description:``},renderedUrl:{required:!0,tsType:{name:`string`},description:``},mimeType:{required:!0,tsType:{name:`string`},description:``},format:{required:!1,tsType:{name:`string`},description:``},inputFormat:{required:!0,tsType:{name:`string`},description:``},isTransparent:{required:!1,tsType:{name:`boolean`},description:``},loop:{required:!1,tsType:{name:`boolean`},description:``},onDownload:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onBack:{required:!0,tsType:{name:`signature`,type:`function`,raw:`() => void`,signature:{arguments:[],return:{name:`void`}}},description:``},onCopyOverride:{required:!1,tsType:{name:`signature`,type:`function`,raw:`(url: string) => Promise<boolean>`,signature:{arguments:[{type:{name:`string`},name:`url`}],return:{name:`Promise`,elements:[{name:`boolean`}],raw:`Promise<boolean>`}}},description:``}}}})))()}var k,A,j,M,N,P,F,I,L,R;function z(){return(z=e((()=>{O(),{userEvent:k,within:A,fn:j}=__STORYBOOK_MODULE_TEST__,M={title:`Components/SuccessView`,component:D,args:{fileName:`animation.mp4`,fileSize:`2.5 MB`,renderedUrl:`data:video/mp4;base64,AAAAIGZ0eXBpc29tAAAAAG1wNDJpc29tAAAAAG1kYXQ=`,mimeType:`video/mp4`,inputFormat:`svg`,onDownload:j(),onBack:j(),onCopyOverride:j()}},N={},P={args:{onCopyOverride:async()=>(await new Promise(e=>setTimeout(e,500)),!0)},play:async({canvasElement:e})=>{let t=A(e).getByRole(`button`,{name:/Copy Data URL/i});await k.click(t)}},F={args:{onCopyOverride:async()=>(await new Promise(e=>setTimeout(e,500)),!1)},play:async({canvasElement:e})=>{let t=A(e).getByRole(`button`,{name:/Copy Data URL/i});await k.click(t)}},I={args:{fileName:`animation.png`,mimeType:`image/png`,renderedUrl:`data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`}},L={args:{fileName:`animation.gif`,mimeType:`image/gif`,renderedUrl:`data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7`}},R=[`Default`,`CopySuccess`,`CopyError`,`APNG`,`GIF`],N.parameters={...N.parameters,docs:{...N.parameters?.docs,source:{originalSource:`{}`,...N.parameters?.docs?.source}}},P.parameters={...P.parameters,docs:{...P.parameters?.docs,source:{originalSource:`{
  args: {
    onCopyOverride: async () => {
      // Simulate network delay
      await new Promise(resolve => setTimeout(resolve, 500));
      return true;
    }
  },
  play: async ({
    canvasElement
  }) => {
    const canvas = within(canvasElement);
    const copyBtn = canvas.getByRole('button', {
      name: /Copy Data URL/i
    });
    await userEvent.click(copyBtn);
  }
}`,...P.parameters?.docs?.source}}},F.parameters={...F.parameters,docs:{...F.parameters?.docs,source:{originalSource:`{
  args: {
    onCopyOverride: async () => {
      // Simulate network delay
      await new Promise(resolve => setTimeout(resolve, 500));
      return false;
    }
  },
  play: async ({
    canvasElement
  }) => {
    const canvas = within(canvasElement);
    const copyBtn = canvas.getByRole('button', {
      name: /Copy Data URL/i
    });
    await userEvent.click(copyBtn);
  }
}`,...F.parameters?.docs?.source}}},I.parameters={...I.parameters,docs:{...I.parameters?.docs,source:{originalSource:`{
  args: {
    fileName: 'animation.png',
    mimeType: 'image/png',
    renderedUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  }
}`,...I.parameters?.docs?.source}}},L.parameters={...L.parameters,docs:{...L.parameters?.docs,source:{originalSource:`{
  args: {
    fileName: 'animation.gif',
    mimeType: 'image/gif',
    renderedUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
  }
}`,...L.parameters?.docs?.source}}}})))()}z();export{I as APNG,F as CopyError,P as CopySuccess,N as Default,L as GIF,R as __namedExportsOrder,M as default};