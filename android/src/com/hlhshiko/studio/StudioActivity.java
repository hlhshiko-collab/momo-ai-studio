package com.hlhshiko.studio;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/** Offline shell. Only the packaged document can receive the private message port. */
public final class StudioActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final String HOME = ORIGIN + "/index.html";
    private static final int PICK = 41, SAVE = 42;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Map<String,Uri> shared = new ConcurrentHashMap<>();
    private WebView web;
    private ReaderAccess reader;
    private WebMessagePort channel;
    private ValueCallback<Uri[]> picker;
    private Intent waiting;
    private boolean ready, sharing, saving;
    private long remaining;
    private OutputStream output;
    private String saveId;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private FrameLayout root;
    private android.widget.TextView starting;
    private boolean rendererLost;
    private final Runnable checkLaunch = () -> {
        if (!ready && !rendererLost && !isFinishing() && !isDestroyed()) {
            starting.setText("AI Studio\n\n启动时间较长，请检查 Android System WebView 版本。\n点此在浏览器中打开工作台");
            starting.setOnClickListener(v -> openSite());
        }
    };

    private void openSite(){
        external(Uri.parse("https://hlhshiko-collab.github.io/momo-ai-studio/"));
    }


    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        reader=new ReaderAccess(this,this::send);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        root.addView(web);
        starting = new android.widget.TextView(this);
        starting.setGravity(android.view.Gravity.CENTER);
        starting.setPadding(40,40,40,40);
        starting.setBackgroundColor(Color.WHITE);
        starting.setTextColor(Color.rgb(9,105,84));
        starting.setTextSize(17);
        starting.setText("AI Studio\n正在打开工作台…");
        root.addView(starting);
        root.postDelayed(checkLaunch, 15000);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets pad = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                return WindowInsets.CONSUMED;
            });
            getWindow().getInsetsController().setSystemBarsAppearance(
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::handleBack);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equalsIgnoreCase(u.getHost())) return req.isForMainFrame() ? unavailable() : null;
                if (!req.getMethod().equals("GET") || !ORIGIN.equals("https://"+u.getAuthority())
                        || !"https".equals(u.getScheme())) return unavailable();
                try {
                    String path = u.getEncodedPath();
                    if (path.startsWith("/incoming/")) {
                        Uri file = shared.remove(path);
                        if (file == null || req.isForMainFrame()) return unavailable();
                        InputStream in = getContentResolver().openInputStream(file);
                        if (in == null) return unavailable();
                        return respond("application/octet-stream", in);
                    }
                    if (!path.matches("/[a-zA-Z0-9._-]+") ||
                            (req.isForMainFrame() && !"/index.html".equals(path))) return unavailable();
                    String mime = path.endsWith(".webp") ? "image/webp" : path.endsWith(".js") ? "application/javascript" :
                            path.endsWith(".css") ? "text/css" : path.endsWith(".svg") ? "image/svg+xml" :
                            path.endsWith(".webmanifest") ? "application/manifest+json" :
                            path.endsWith(".html") ? "text/html" : "text/plain";
                    return respond(mime, getAssets().open(path.substring(1)));
                } catch (Exception e) { return unavailable(); }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.isForMainFrame() && r.hasGesture()) external(r.getUrl());
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Do not reissue a potentially billable request after Android reclaims a renderer.
                rendererLost=true;
                ReaderService.end();
                ready=false;
                if(channel!=null){channel.close();channel=null;}
                root.removeCallbacks(checkLaunch);
                root.removeView(view);
                view.destroy();
                shared.clear();
                if(isFinishing()||isDestroyed())return true;
                new AlertDialog.Builder(StudioActivity.this)
                    .setTitle("工作台已暂停")
                    .setMessage("系统已关闭页面。可以重新打开，已提交的生成任务请先查看任务列表，避免重复扣费。若反复出现，请更新 Android System WebView。")
                    .setPositiveButton("重新打开",(d,which)->recreate())
                    .setNegativeButton("使用网页版",(d,which)->{openSite();finish();})
                    .setOnCancelListener(d->finish()).show();
                return true;
            }
            @Override public void onPageFinished(WebView view,String url) {
                if (!HOME.equals(url) || channel != null) return;
                WebMessagePort[] pair = view.createWebMessageChannel();
                channel = pair[0];
                channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
                    @Override public void onMessage(WebMessagePort port,WebMessage message) {
                        if (pair[0] != channel || isDestroyed()) return;
                        try { received(new JSONObject(message.getData())); }
                        catch (Exception e) { if (saving) finishSave("保存中断，请重试。"); }
                    }
                });
                view.postWebMessage(new WebMessage("studio-port",new WebMessagePort[]{pair[1]}), Uri.parse(ORIGIN));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null || saving) { cb.onReceiveValue(null); return true; }
                picker=cb;
                String[] types=p.getAcceptTypes();
                String type=types.length==1 && types[0].contains("/") ? types[0] : "*/*";
                if(types.length>0 && "video/mp4".equals(types[0])) type="video/mp4";
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(type).addCategory(Intent.CATEGORY_OPENABLE);
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,p.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try {startActivityForResult(i,PICK);}
                catch (ActivityNotFoundException e) {picker=null;cb.onReceiveValue(null);note("未找到系统文件管理器。");}
                return true;
            }
            @Override public void onShowCustomView(View custom, CustomViewCallback cb) {
                if (fullView!=null) {cb.onCustomViewHidden();return;}
                fullView=custom;fullCallback=cb;
                root.addView(fullView, new FrameLayout.LayoutParams(-1,-1));
            }
            @Override public void onHideCustomView() {exitFull();}
        });
        if(saved==null) waiting=getIntent();
        web.loadUrl(HOME);
    }

    private WebResourceResponse respond(String mime,InputStream in){
        Map<String,String> h=new HashMap<>();
        h.put("Cache-Control","no-store");
        h.put("X-Content-Type-Options","nosniff");
        h.put("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                +"connect-src https: data: blob:; img-src 'self' https: data: blob:; media-src https: blob: data:; "
                +"manifest-src 'self'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'");
        return new WebResourceResponse(mime,mime.equals("application/octet-stream")?null:"utf-8",200,"OK",h,in);
    }
    private WebResourceResponse unavailable(){
        return new WebResourceResponse("text/plain","utf-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
    }
    private void external(Uri uri) {
        if(!"https".equals(uri.getScheme()) || uri.getHost()==null || HOST.equals(uri.getHost()) || uri.getUserInfo()!=null)return;
        try { startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch(ActivityNotFoundException e){note("没有可用的浏览器。");}
    }
    private void note(String msg){Toast.makeText(this,msg,Toast.LENGTH_SHORT).show();}
    private void send(JSONObject msg){
        if(channel!=null && !isDestroyed())channel.postMessage(new WebMessage(msg.toString()));
    }
    private void signal(String op, String message) {
        try {send(new JSONObject().put("op",op).put("message",message).put("id",saveId));}
        catch(JSONException ignored) {}
    }
    private void received(JSONObject event) throws Exception {
        String op=event.optString("op");
        if (op.equals("ready")) {
            ready=true;
            root.removeCallbacks(checkLaunch);
            root.removeView(starting);
            dispatchIntent();
            reader.state("");
            return;
        }
        if (!ready)return;
        if(op.equals("readerStart")||op.equals("readerStop")){
            reader.handle(event);
            return;
        }
        if (op.equals("release")){shared.clear();sharing=false;return;}
        if (op.equals("external")){external(Uri.parse(event.getString("url")));return;}
        if (op.equals("save") && !saving && picker==null) {
            saveId=event.getString("id");
            saving=true;
            remaining=event.getLong("size");
            String name=event.getString("name").replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]","_");
            if(remaining<=0||remaining>512L*1024*1024||name.length()>230||
                    !name.matches("(?i).+\\.(docx|pptx|xlsx|pdf|txt|json|md|tsv|csv|png|jpe?g|gif|webp|avif|svg|mp4)")){
                finishSave("文件格式或大小不支持保存。");return;
            }
            String mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                    name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT));
            if(mime==null)mime="application/octet-stream";
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE,name),SAVE);
            return;
        }
        if (!saving||!event.optString("id").equals(saveId))return;
        if (op.equals("abort")) {finishSave("未能完成下载。");return;}
        if (!op.equals("chunk")||output==null)return;
        final String encoded=event.getString("content");
        final OutputStream target=output;
        if (encoded.length()>262144) {finishSave("保存分块过大。");return;}
        io.execute(()->{
            try{
                byte[] bytes=Base64.decode(encoded,Base64.NO_WRAP);
                if(bytes.length==0 || bytes.length>remaining) throw new IOException();
                target.write(bytes);
                remaining-=bytes.length;
                boolean end=remaining==0;
                if(end)target.close();
                runOnUiThread(()->{
                    if(output!=target)return;
                    if(end){output=null;finishSave("文件已保存。");}
                    else signal("next","");
                });
            }catch(Exception e){runOnUiThread(()->{if(output==target)finishSave("写入失败，请选择其他位置。");});}
        });
    }
    private void finishSave(String msg){
        OutputStream old=output;output=null;
        if(old!=null)io.execute(()->{try{old.close();}catch(IOException ignored){}});
        if(saving){signal("saved",msg);note(msg);}
        saveId=null;saving=false;
    }
    @Override protected void onActivityResult(int request,int code,Intent data){
        super.onActivityResult(request,code,data);
        reader.result(request,code,data);
        if(request==PICK && picker!=null){
            ValueCallback<Uri[]> cb=picker;picker=null;
            List<Uri> files=new ArrayList<>();
            if(code==RESULT_OK && data!=null) {
                ClipData clip=data.getClipData();
                if(clip!=null){
                    for(int i=0;i<clip.getItemCount();i++)addContent(files,clip.getItemAt(i).getUri());
                } else addContent(files,data.getData());
            }
            cb.onReceiveValue(files.isEmpty()?null:files.toArray(new Uri[0]));
        } else if(request==SAVE && saving){
            final Uri uri=data!=null?data.getData():null;
            if(code!=RESULT_OK||uri==null||!"content".equals(uri.getScheme())) {finishSave("已取消保存。");return;}
            io.execute(()->{
                try{
                    OutputStream out=getContentResolver().openOutputStream(uri,"w");
                    if(out==null)throw new IOException();
                    runOnUiThread(()->{
                        if (isDestroyed()||!saving) { try{out.close();}catch(IOException ignored){} return; }
                        output=out;signal("next","");
                    });
                }catch(Exception e){runOnUiThread(()->finishSave("无法写入，请更换保存位置。"));}
            });
        }
    }
    private static void addContent(List<Uri> files,Uri uri){
        if(uri!=null && "content".equals(uri.getScheme()) && !files.contains(uri))files.add(uri);
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // A plain launcher tap must not replace an incoming file during startup.
        if (Intent.ACTION_MAIN.equals(intent.getAction()) || intent.getAction()==null)return;
        waiting=intent;dispatchIntent();
    }
    private void dispatchIntent(){
        if(!ready||waiting==null)return;
        Intent i=waiting;waiting=null;
        String action=i.getAction();
        if(action==null)return;
        if(action.matches(java.util.regex.Pattern.quote(getPackageName())+"\\.(chat|image|video|screen)")){
            signal("open",action.substring(action.lastIndexOf('.')+1));return;
        }
        if(!Intent.ACTION_SEND.equals(action)&&!Intent.ACTION_SEND_MULTIPLE.equals(action))return;
        if(sharing||saving){note("请先处理当前文件，再分享。");return;}
        List<Uri> files=new ArrayList<>();
        try {
            ClipData clip=i.getClipData();
            if(clip!=null)for(int j=0;j<clip.getItemCount()&&files.size()<=10;j++)
                addContent(files,clip.getItemAt(j).getUri());
            if(files.isEmpty()){
                if(Intent.ACTION_SEND.equals(action))addContent(files,i.getParcelableExtra(Intent.EXTRA_STREAM));
                else{
                    List<Uri> streams=i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                    if(streams!=null)for(Uri u:streams){addContent(files,u); if(files.size()>10)break;}
                }
            }
            if(files.size()>10){note("请一次分享不超过 10 份素材。");return;}
            CharSequence raw=i.getCharSequenceExtra(Intent.EXTRA_TEXT);
            final String text=raw==null?"":raw.toString();
            if(text.length()>120000){note("文字超过 12 万字符，请分段分享。");return;}
            if(files.isEmpty() && text.trim().isEmpty()) {note("分享内容为空。");return;}
            sharing=true;
            io.execute(()->prepareShare(files,text));
        }catch(Exception e){note("无法读取分享内容，请从应用内选取。");}
    }
    private void prepareShare(List<Uri> files,String text){
        try{
            JSONArray items=new JSONArray();
            long total=0;
            for(Uri uri:files){
                String path="/incoming/"+UUID.randomUUID();
                String mime=getContentResolver().getType(uri);
                String name=null;
                long size=-1;
                try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                    if(c!=null && c.moveToFirst()){
                        name=c.getString(0);
                        if(!c.isNull(1))size=c.getLong(1);
                    }
                }
                if(size>64L*1024*1024 || (total+=Math.max(0,size))>64L*1024*1024)throw new IOException();
                if(name==null||name.length()>255)name="分享文件";
                shared.put(path,uri);
                items.put(new JSONObject().put("path",path).put("name",name).put("type",mime).put("size",size));
            }
            JSONObject msg=new JSONObject().put("op","share").put("files",items).put("text",text);
            runOnUiThread(()->send(msg));
        }catch(Exception e){
            shared.clear();runOnUiThread(()->{sharing=false;note("无法读取分享，请检查授权或文件是否超过 64 MB。");});
        }
    }
    private void exitFull(){
        if(fullView==null)return;
        root.removeView(fullView);fullView=null;
        fullCallback.onCustomViewHidden();fullCallback=null;
    }
    private void handleBack(){
        if(rendererLost){finish();return;}
        if(fullView!=null){exitFull();return;}
        web.evaluateJavascript("Boolean(window.studioBack && window.studioBack())",result->{
            if(!"true".equals(result))moveTaskToBack(true);
        });
    }
    @Override public void onBackPressed(){handleBack();}
    @Override public Object onRetainNonConfigurationInstance(){return reader.retain();}
    @Override public void onRequestPermissionsResult(int request,String[] names,int[] grants){
        super.onRequestPermissionsResult(request,names,grants);
        reader.permissions(request);
    }
    @Override protected void onStart(){super.onStart();ReaderService.studioVisible(true);}
    @Override protected void onStop(){ReaderService.studioVisible(false);super.onStop();}
    @Override protected void onPause(){reader.pause();super.onPause();if(!rendererLost)web.onPause();}
    @Override protected void onResume(){super.onResume();reader.resume();if(!rendererLost)web.onResume();}
    @Override protected void onDestroy(){
        reader.destroy();
        root.removeCallbacks(checkLaunch);
        if(picker!=null && !rendererLost)picker.onReceiveValue(null);
        shared.clear();saving=false;
        if(channel!=null){channel.close();channel=null;}
        finishSave("");io.shutdown();root.removeAllViews();if(!rendererLost)web.destroy();super.onDestroy();
    }
}
