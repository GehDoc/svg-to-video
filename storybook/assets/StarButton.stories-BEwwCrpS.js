import{n as e}from"./rolldown-runtime-Dxh6kD9_.js";import{D as t,T as n,et as r,n as i,r as a,w as o}from"./iframe-AdoMbfgy.js";import{n as s,t as c}from"./StarButton-DPDE5F5k.js";var l,u,d,f,p,m,h,g;function _(){return(_=e((()=>{r(),a(),n(),s(),l=t(),u={title:`Components/StarButton`,component:c,tags:[`autodocs`]},d={},f={args:{size:`medium`}},p={args:{showCount:!1}},m={decorators:[e=>{let t=new i({defaultOptions:{queries:{retry:!1}}});return t.setQueryDefaults([`github-repo-stars`],{queryFn:()=>new Promise(()=>{}),staleTime:1/0}),(0,l.jsx)(o,{client:t,children:(0,l.jsx)(e,{})})}]},h={decorators:[e=>{let t=new i;return t.setQueryData([`github-repo-stars`],null),(0,l.jsx)(o,{client:t,children:(0,l.jsx)(e,{})})}]},g=[`Default`,`Medium`,`WithoutCount`,`Loading`,`Fallback`],d.parameters={...d.parameters,docs:{...d.parameters?.docs,source:{originalSource:`{}`,...d.parameters?.docs?.source}}},f.parameters={...f.parameters,docs:{...f.parameters?.docs,source:{originalSource:`{
  args: {
    size: 'medium'
  }
}`,...f.parameters?.docs?.source}}},p.parameters={...p.parameters,docs:{...p.parameters?.docs,source:{originalSource:`{
  args: {
    showCount: false
  }
}`,...p.parameters?.docs?.source}}},m.parameters={...m.parameters,docs:{...m.parameters?.docs,source:{originalSource:`{
  decorators: [Story => {
    const client = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false
        }
      }
    });
    client.setQueryDefaults(['github-repo-stars'], {
      queryFn: () => new Promise(() => {}),
      staleTime: Infinity
    });
    return <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>;
  }]
}`,...m.parameters?.docs?.source}}},h.parameters={...h.parameters,docs:{...h.parameters?.docs,source:{originalSource:`{
  decorators: [Story => {
    const client = new QueryClient();
    client.setQueryData(['github-repo-stars'], null);
    return <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>;
  }]
}`,...h.parameters?.docs?.source}}}})))()}_();export{d as Default,h as Fallback,m as Loading,f as Medium,p as WithoutCount,g as __namedExportsOrder,u as default};