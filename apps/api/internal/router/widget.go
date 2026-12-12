package router

// WidgetJS is the embeddable checkout widget served at /widget.js.
const WidgetJS = `(function(){
  "use strict";
  var API="https://api.addrpass.com";
  var APP="https://addrpass.com";

  function AddrPass(opts){
    this.clientId=opts.clientId||"";
    this.redirectUri=opts.redirectUri||window.location.origin+"/addrpass/callback";
    this.scope=opts.scope||"delivery";
    this.onToken=opts.onToken||function(){};
    this.onError=opts.onError||function(){};
  }

  // OAuth state must be unguessable: it ties the consent response to this
  // page, so it comes from the browser's CSPRNG.
  function randomState(){
    var bytes=new Uint8Array(16);
    (window.crypto||window.msCrypto).getRandomValues(bytes);
    var out="";
    for(var i=0;i<bytes.length;i++){out+=("0"+bytes[i].toString(16)).slice(-2);}
    return out;
  }

  AddrPass.prototype.authorize=function(){
    var state=randomState();
    var url=APP+"/authorize?client_id="+encodeURIComponent(this.clientId)
      +"&redirect_uri="+encodeURIComponent(this.redirectUri)
      +"&scope="+encodeURIComponent(this.scope)
      +"&state="+state;

    var w=600,h=700;
    var left=(screen.width-w)/2;
    var top=(screen.height-h)/2;
    var popup=window.open(url,"addrpass_consent","width="+w+",height="+h+",left="+left+",top="+top);

    var self=this;
    window.addEventListener("message",function handler(e){
      if(e.origin!==APP)return;
      var data=e.data||{};
      // A response carrying a different state belongs to another request.
      if(data.state&&data.state!==state)return;
      window.removeEventListener("message",handler);
      if(popup)popup.close();
      if(data.error){self.onError(data.error);return;}
      self.onToken(data);
    });
  };

  AddrPass.prototype.renderButton=function(container){
    var el=typeof container==="string"?document.querySelector(container):container;
    if(!el)return;
    var btn=document.createElement("button");
    btn.type="button";
    btn.innerHTML='<svg width="16" height="16" viewBox="0 0 32 32" fill="none" style="vertical-align:middle;margin-right:6px"><path d="M16 2L4 8v8c0 8.4 5.12 16.24 12 18 6.88-1.76 12-9.6 12-18V8L16 2z" fill="#0F172A"/><circle cx="16" cy="13" r="3" fill="#22D3EE"/><path d="M14 15.5L13 22h6l-1-6.5" fill="#22D3EE" opacity="0.7"/></svg><span>Share via AddrPass</span>';
    btn.style.cssText="display:inline-flex;align-items:center;padding:10px 20px;border-radius:8px;border:1px solid #E2E8F0;background:#fff;color:#0F172A;font-family:-apple-system,sans-serif;font-size:14px;font-weight:600;cursor:pointer;transition:all 0.2s";
    btn.onmouseover=function(){btn.style.borderColor="#22D3EE";btn.style.boxShadow="0 2px 8px rgba(34,211,238,0.15)"};
    btn.onmouseout=function(){btn.style.borderColor="#E2E8F0";btn.style.boxShadow="none"};
    var self=this;
    btn.onclick=function(){self.authorize()};
    el.appendChild(btn);
  };

  window.AddrPass=AddrPass;
})();`
