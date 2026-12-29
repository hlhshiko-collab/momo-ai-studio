package com.hlhshiko.studio;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import java.lang.ref.WeakReference;
import java.util.function.Consumer;
import org.json.*;

/** Consent chain belongs to the visible activity. Never restore an old grant or put a Key in an Intent. */
final class ReaderAccess {
    private static final int OVERLAY=61, NOTIFICATION=62, CAPTURE=63;
    private static final String NOTIFY=android.Manifest.permission.POST_NOTIFICATIONS;
    private static WeakReference<ReaderAccess> listener=new WeakReference<>(null);
    private final Activity owner;
    private final Consumer<JSONObject> report;
    private VisionCall.Config pending;
    private int waiting;
    private boolean resumed;
    // Android may recreate the activity while the system consent sheet is in front.
    // Retain only the in-flight request in memory. Never serialize a credential, result or token.
    private static final class Pending {
        VisionCall.Config config;
        final int step;
        Pending(VisionCall.Config config,int step){this.config=config;this.step=step;}
    }
    Object retain(){
        return pending!=null && waiting!=0 ? new Pending(pending,waiting) : null;
    }
    ReaderAccess(Activity owner,Consumer<JSONObject> report){
        this.owner=owner;
        this.report=report;
        Object previous=owner.getLastNonConfigurationInstance();
        if(previous instanceof Pending){
            Pending request=(Pending)previous;
            pending=request.config;
            waiting=request.step;
            request.config=null;
        }
        listener=new WeakReference<>(this);
    }
    void resume(){resumed=true; state("");}
    void pause(){resumed=false;}
    void destroy(){
        pending=null;
        if(listener.get()==this)listener.clear();
    }
    static void changed(String message){
        ReaderAccess current=listener.get();
        if(current!=null)current.state(message);
    }
    void state(String message){
        VisionCall.Config active=ReaderService.activeConfig();
        String status=active!=null?"active":pending!=null || ReaderService.starting()?"starting":"idle";
        try {
            JSONObject data=new JSONObject().put("op","readerState").put("state",status).put("message",message);
            if(active!=null)data.put("provider",active.provider).put("model",active.model)
                    .put("question",active.question).put("hd",active.hd).put("localOnly",active.localOnly);
            report.accept(data);
        } catch(JSONException ignored){}
    }
    void handle(JSONObject event){
        if("readerStop".equals(event.optString("op"))){
            pending=null;
            ReaderService.end();
            state("已结束悬浮识屏。");
            return;
        }
        if(!resumed || !owner.hasWindowFocus() || pending!=null || ReaderService.activeConfig()!=null || ReaderService.starting()){
            state("请在应用内操作，或先结束当前悬浮识屏。");
            return;
        }
        try{
            pending=new VisionCall.Config(event);
            state("请按系统提示授权。");
            if(pending.customHost()){
                new AlertDialog.Builder(owner).setTitle("确认识屏服务地址")
                    .setMessage("点取景图标读屏会把当前画面、增强模式识别的文字、问题和 API Key 发送到你填写的服务地址。\n\n"+
                        pending.url.getAuthority()+"\n\n请确认你信任这个地址。")
                    .setPositiveButton("继续",(d,i)->begin())
                    .setNegativeButton("取消",(d,i)->fail("已取消开启。"))
                    .setOnCancelListener(d->fail("已取消开启。")).show();
            } else begin();
        }catch(Exception e){fail("请检查 HTTPS 服务地址、Key、模型名称和问题。");}
    }
    private void begin(){
        if(pending==null)return;
        if(Settings.canDrawOverlays(owner)){notification();return;}
        waiting=OVERLAY;
        state("找到 AI Studio 识屏版，允许显示在其他应用上层，再返回这里。");
        try{
            owner.startActivityForResult(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:"+owner.getPackageName())),OVERLAY);
        }catch(Exception e){
            try{owner.startActivityForResult(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),OVERLAY);}
            catch(Exception ignored){fail("请在系统设置中为 AI Studio 识屏版开启悬浮窗权限后重试。");}
        }
    }
    private void notification(){
        if(Build.VERSION.SDK_INT>=33 && owner.checkSelfPermission(NOTIFY)!=PackageManager.PERMISSION_GRANTED){
            SharedPreferences seen=owner.getSharedPreferences("reader", Context.MODE_PRIVATE);
            if(!seen.getBoolean("askedNotifications",false)){
                waiting=NOTIFICATION;
                seen.edit().putBoolean("askedNotifications",true).apply();
                try{owner.requestPermissions(new String[]{NOTIFY},NOTIFICATION);return;}
                catch(RuntimeException ignored){}
            }
        }
        capture();
    }
    void permissions(int request){
        // Notification is optional. Long press and the app's own Stop action always remain available.
        if(request==NOTIFICATION && waiting==request && pending!=null)capture();
    }
    private void capture(){
        waiting=CAPTURE;
        state("请选择共享范围，确认后切到想看的应用。");
        try{
            MediaProjectionManager manager=owner.getSystemService(MediaProjectionManager.class);
            owner.startActivityForResult(manager.createScreenCaptureIntent(),CAPTURE);
        }catch(Exception e){fail("此设备无法开启系统屏幕共享，可改用手动截图。");}
    }
    void result(int request,int code,Intent data){
        if(request!=waiting || pending==null)return;
        if(request==OVERLAY){
            if(Settings.canDrawOverlays(owner))notification();
            else fail("没有悬浮窗权限。请在系统里允许 AI Studio 识屏版显示在其他应用上层。");
        }else if(request==CAPTURE){
            if(code!=Activity.RESULT_OK || data==null){fail("已取消共享，没有读取画面。");return;}
            if(!Settings.canDrawOverlays(owner)){fail("请重新允许悬浮窗权限。");return;}
            VisionCall.Config config=pending;
            pending=null;waiting=0;
            try{
                ReaderService.launch(owner,config,data);
                state("已获本次授权，正在准备悬浮球…");
            }catch(RuntimeException e){fail("系统未允许启动，请保持应用在前台并重试。");}
        }
    }
    private void fail(String message){pending=null;waiting=0;state(message);}
}
