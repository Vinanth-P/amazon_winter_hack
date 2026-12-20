package in.blanketrun.app;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.speech.tts.TextToSpeech;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.lang.ref.WeakReference;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class MainActivity extends Activity {
    private static final String ORIGIN = BuildConfig.SITE;
    private static WeakReference<MainActivity> current = new WeakReference<>(null);
    private static final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView web;
    private GeolocationPermissions.Callback location;
    private String locationOrigin;
    private PermissionRequest microphone;
    private ValueCallback<Uri[]> file;
    private TextToSpeech tts;
    private boolean ready;
    private volatile String chatApi="", chatToken="";
    private volatile long lastMessage=System.currentTimeMillis();
    private boolean allowed(String permission) { return checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED; }
    private boolean trusted(Uri uri) {
        return uri!=null && "https".equals(uri.getScheme()) && ORIGIN.equals("https://"+uri.getEncodedAuthority());
    }
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        current=new WeakReference<>(this);
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("updates","Group updates",NotificationManager.IMPORTANCE_DEFAULT));
        web=new WebView(this);
        setContentView(web);
        web.setOnApplyWindowInsetsListener((view,insets)->{
            if(Build.VERSION.SDK_INT>=30){
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                view.setPadding(i.left,i.top,i.right,i.bottom);
            }
            return insets;
        });
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setGeolocationEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Bridge(),"BlanketAndroid");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r) {
                Uri u=r.getUrl();
                if(!r.isForMainFrame())return true;
                if(trusted(u))return false;
                if("https".equals(u.getScheme())||"tel".equals(u.getScheme())){
                    try{startActivity(new Intent("tel".equals(u.getScheme())?Intent.ACTION_DIAL:Intent.ACTION_VIEW,u));}
                    catch(ActivityNotFoundException ignored){}
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                Uri u=r.getUrl();
                if(!trusted(u) && !r.isForMainFrame())return null;
                String path=u.getPath();
                if(trusted(u)&&path!=null&&(path.equals("/")||path.matches("/assets/[A-Za-z0-9._-]+")||path.equals("/logo.svg"))){
                    String name=path.equals("/")?"index.html":path.substring(1);
                    String ext=name.substring(name.lastIndexOf('.')+1);
                    String mime=ext.equals("js")?"text/javascript":MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                    if(ext.equals("woff2"))mime="font/woff2";
                    try{
                        Map<String,String> h=new HashMap<>();
                        h.put("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self' https://*.amazonaws.com blob: data:; img-src 'self' https://*.amazonaws.com blob: data:; font-src 'self' data:; media-src blob:; frame-src 'none'; object-src 'none'; base-uri 'none'");
                        return new WebResourceResponse(mime==null?"application/octet-stream":mime,"UTF-8",200,"OK",h,getAssets().open(name));
                    }catch(IOException ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onGeolocationPermissionsShowPrompt(String origin,GeolocationPermissions.Callback cb){
                if(!trusted(Uri.parse(origin))){cb.invoke(origin,false,false);return;}
                if(allowed(Manifest.permission.ACCESS_FINE_LOCATION)){cb.invoke(origin,true,false);return;}
                location=cb;locationOrigin=origin;
                requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION},1);
            }
            @Override public void onPermissionRequest(PermissionRequest p){
                if(!trusted(p.getOrigin()) || !Arrays.asList(p.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)){p.deny();return;}
                microphone=p;
                if(allowed(Manifest.permission.RECORD_AUDIO))micResult();
                else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},2);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest p){if(p==microphone)microphone=null;}
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(file!=null)file.onReceiveValue(null);
                file=cb;
                try{startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"),4);}
                catch(ActivityNotFoundException e){file=null;cb.onReceiveValue(null);}
                return true;
            }
        });
        tts=new TextToSpeech(this,status->ready=status==TextToSpeech.SUCCESS);
        web.loadUrl(ORIGIN+"/");
    }
    private void micResult(){
        PermissionRequest p=microphone;microphone=null;
        if(p==null)return;
        if(allowed(Manifest.permission.RECORD_AUDIO))p.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else p.deny();
    }
    @Override public void onRequestPermissionsResult(int code,String[] perms,int[] results){
        super.onRequestPermissionsResult(code,perms,results);
        if(code==1&&location!=null){location.invoke(locationOrigin,allowed(Manifest.permission.ACCESS_COARSE_LOCATION),false);location=null;}
        if(code==2)micResult();
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==4&&file!=null){
            Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
            file.onReceiveValue(uri!=null&&"content".equals(uri.getScheme())?new Uri[]{uri}:null);file=null;
        }
    }
    @Override public void onResume(){super.onResume();web.onResume();RunService.foreground(true);}
    @Override public void onPause(){RunService.foreground(false);web.onPause();super.onPause();}
    @Override public void onDestroy(){
        if(current.get()==this){current.clear();RunService.stop(this);}
        if(tts!=null)tts.shutdown();
        web.destroy();super.onDestroy();
    }
    @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else moveTaskToBack(true);}

    static void reportStop(String run){
        MainActivity a=current.get();
        if(a!=null)a.runOnUiThread(()->a.web.evaluateJavascript("window.dispatchEvent(new CustomEvent('blanket-stop',{detail:"+JSONObject.quote(run)+"}))",null));
    }
    private void notifyUpdate(String title,String body){
        if(!getSystemService(NotificationManager.class).areNotificationsEnabled())return;
        PendingIntent pi=PendingIntent.getActivity(this,2,new Intent(this,MainActivity.class),PendingIntent.FLAG_IMMUTABLE);
        getSystemService(NotificationManager.class).notify(83,new Notification.Builder(this,"updates")
            .setSmallIcon(android.R.drawable.ic_dialog_email).setContentTitle(title).setContentText(body)
            .setContentIntent(pi).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).build());
    }
    static void pollChat(){
        MainActivity a=current.get();
        if(a==null||a.chatToken.isEmpty())return;
        final String url=a.chatApi,token=a.chatToken;
        io.execute(()->{
            HttpURLConnection c=null;
            try{
                c=(HttpURLConnection)new URL(url+"/chat").openConnection();
                c.setInstanceFollowRedirects(false);c.setReadTimeout(8000);c.setConnectTimeout(7000);
                c.setRequestProperty("Authorization","Bearer "+token);
                if(c.getResponseCode()!=200)return;
                StringBuilder text=new StringBuilder();
                try(BufferedReader in=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                    for(String line;(line=in.readLine())!=null;)text.append(line);
                }
                JSONArray rooms=new JSONObject(text.toString()).getJSONArray("rooms");
                long latest=a.lastMessage;
                for(int i=0;i<rooms.length();i++){
                    JSONObject room=rooms.getJSONObject(i),last=room.optJSONObject("last");
                    if(last!=null&&!room.optBoolean("muted")&&room.optInt("unread")>0)latest=Math.max(latest,last.optLong("time"));
                }
                if(latest>a.lastMessage && token.equals(a.chatToken)&&url.equals(a.chatApi)&&current.get()==a){
                    a.lastMessage=latest;a.notifyUpdate("Blanket Run","New group message");
                }
            }catch(Exception ignored){}finally{if(c!=null)c.disconnect();}
        });
    }
    final class Bridge {
        @JavascriptInterface public boolean start(String data){return RunService.start(MainActivity.this,data);}
        @JavascriptInterface public void stop(){RunService.stop(MainActivity.this);}
        @JavascriptInterface public void voice(boolean on){RunService.setVoice(on);}
        @JavascriptInterface public void speak(String text,boolean hi){
            runOnUiThread(()->{if(!ready)return;if(text.isEmpty()){tts.stop();return;}
                tts.setLanguage(new Locale(hi?"hi":"en","IN"));tts.speak(text,TextToSpeech.QUEUE_FLUSH,null,"turn");});
        }
        @JavascriptInterface public void alerts(String api,String token,boolean enabled){
            if(!enabled||!RunPolicy.trustedEndpoint(BuildConfig.API_BASE,api)){chatToken="";chatApi="";return;}
            if(!api.equals(chatApi))lastMessage=System.currentTimeMillis();
            chatApi=api;chatToken=token;
        }
        @JavascriptInterface public void notify(String title,String body){notifyUpdate(title,body);}
        @JavascriptInterface public boolean notificationsAllowed(){return getSystemService(NotificationManager.class).areNotificationsEnabled();}
        @JavascriptInterface public void requestNotifications(){
            if(Build.VERSION.SDK_INT>=33&&!notificationsAllowed())runOnUiThread(()->requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},3));
        }
    }
}
