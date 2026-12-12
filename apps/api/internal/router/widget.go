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
    btn.innerHTML='<svg width="16" height="16" viewBox="0 0 32 32" fill="none" style="vertical-align:middle;margin-right:6px"><rect width="32" height="32" rx="8" fill="#1B1440"/><path d="M8 6h16a2 2 0 0 1 2 2v5.5a2.5 2.5 0 0 0 0 5V24a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-5.5a2.5 2.5 0 0 0 0-5V8a2 2 0 0 1 2-2Z" fill="#fff"/><rect x="10" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440"/><rect x="11.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff"/><rect x="17" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440"/><rect x="18.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff"/><rect x="10" y="18.5" width="5" height="5" rx="1.3" fill="#1B1440"/><rect x="11.7" y="20.2" width="1.6" height="1.6" rx=".4" fill="#fff"/><rect x="18.2" y="19.7" width="2.6" height="2.6" rx=".7" fill="#1B1440"/></svg><span>Share via AddrPass</span>';
    btn.style.cssText="display:inline-flex;align-items:center;padding:10px 20px;border-radius:8px;border:1px solid #E2E8F0;background:#fff;color:#0F172A;font-family:-apple-system,sans-serif;font-size:14px;font-weight:600;cursor:pointer;transition:all 0.2s";
    btn.onmouseover=function(){btn.style.borderColor="#22D3EE";btn.style.boxShadow="0 2px 8px rgba(34,211,238,0.15)"};
    btn.onmouseout=function(){btn.style.borderColor="#E2E8F0";btn.style.boxShadow="none"};
    var self=this;
    btn.onclick=function(){self.authorize()};
    el.appendChild(btn);
  };

  window.AddrPass=AddrPass;
})();`
