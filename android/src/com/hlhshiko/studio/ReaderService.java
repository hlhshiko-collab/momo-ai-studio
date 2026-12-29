package com.hlhshiko.studio;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.*;
import android.provider.Settings;
import android.view.WindowManager;
import android.widget.Toast;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.RejectedExecutionException;

/** User-initiated, visible projection session. The display has no output surface between user taps. */
public final class ReaderService extends Service implements ReaderOverlay.Actions {
    private static final String CHANNEL="studio-screen", STOP="reader.stop";
    private static final int NOTICE=701;
    // Only touched on the process main thread. A service restart cannot replay a permission token.
    private static ReaderService current;
    private static VisionCall.Config incoming;
    private static Intent grant;
    private static boolean inStudio;

    static boolean starting(){return incoming!=null;}
    static VisionCall.Config activeConfig(){return current==null?null:current.config;}
    static void launch(Context ctx,VisionCall.Config config,Intent data){
        if(current!=null || starting())return;
        incoming=config;
        grant=data;
        try{
            if(ctx.startForegroundService(new Intent(ctx,ReaderService.class))==null)
                throw new IllegalStateException();
        }catch(RuntimeException e){incoming=null;grant=null;throw e;}
    }
    static void end(){
        incoming=null;grant=null;
        if(current!=null)current.stop();
    }
    static void studioVisible(boolean shown){
        inStudio=shown;
        if(current!=null){
            if(shown && current.grabbing)current.invalidate();
            if(shown && current.recognizing)current.cancel();
            current.overlay.hide(shown||current.grabbing);
        }
    }

    private final Handler main=new Handler(Looper.getMainLooper());
    // Cancelling a grab must never remove a queued projection-stop callback.
    private final Handler platform=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    // The native recognizer is blocking. Never queue old screenshots or delay network cancellation.
    private static final ThreadPoolExecutor OCR=new ThreadPoolExecutor(0,1,15L,
            TimeUnit.SECONDS,new SynchronousQueue<Runnable>());
    private boolean recognizing;
    private VisionCall.Config config;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ReaderOverlay overlay;
    private ImageReader frames;
    private VisionCall call;
    private int sequence;
    private boolean closed,grabbing,registered,visible=true;
    private long startTime;
    private Point size;
    private Context windowContext;

    private final BroadcastReceiver lock=new BroadcastReceiver(){
        @Override public void onReceive(Context c,Intent event){
            if(Intent.ACTION_SCREEN_OFF.equals(event.getAction()))finish("锁屏后已结束识屏。");
        }
    };
    private final MediaProjection.Callback callback=new MediaProjection.Callback(){
        @Override public void onStop(){finish("系统已结束本次屏幕共享。");}
        @Override public void onCapturedContentResize(int width,int height){
            if(closed||width<1||height<1)return;
            resize(ReaderFrame.size(width,height,config.hd));
        }
        @Override public void onCapturedContentVisibilityChanged(boolean isVisible){
            visible=isVisible;
        }
    };
    @Override public IBinder onBind(Intent i){return null;}

    private void foreground(){
        NotificationChannel channel=new NotificationChannel(CHANNEL,"悬浮识屏",NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        PendingIntent open=PendingIntent.getActivity(this,0,
            new Intent(this,StudioActivity.class).setAction(getPackageName()+".screen"),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,ReaderService.class).setAction(STOP),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder builder=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(R.drawable.reader).setOngoing(true).setOnlyAlertOnce(true)
                .setContentTitle(config.localOnly?"AI Studio · 仅本机识字":"AI Studio 识屏版 · 悬浮识屏已开启")
                .setContentText("点取景图标读屏，点圆环看回答，长按可结束")
                .setContentIntent(open).setVisibility(Notification.VISIBILITY_PRIVATE)
                .addAction(new Notification.Action.Builder(null,"结束共享",stop).build());
        if(Build.VERSION.SDK_INT>=31)builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        if(Build.VERSION.SDK_INT>=29)startForeground(NOTICE,builder.build(),ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(NOTICE,builder.build());
    }
    @Override public int onStartCommand(Intent i,int flags,int startId){
        if(i==null || STOP.equals(i.getAction())){stop();return START_NOT_STICKY;}
        if(current==this)return START_NOT_STICKY;
        Intent token=grant;grant=null;
        config=incoming;incoming=null;
        if(token==null||config==null||closed){stopSelf();return START_NOT_STICKY;}
        try{
            foreground();
            if(!permitted())throw new IllegalStateException();
            projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,token);
            if(projection==null)throw new IllegalStateException();
            projection.registerCallback(callback,platform);
            windowContext=this;
            if(Build.VERSION.SDK_INT>=30){
                windowContext=createDisplayContext(getSystemService(DisplayManager.class)
                        .getDisplay(android.view.Display.DEFAULT_DISPLAY))
                        .createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,null);
            }
            size=deviceSize();
            // One virtual display per user grant, including on Android 14+. No listener or pixel buffer at rest.
            display=projection.createVirtualDisplay("AI Studio",size.x,size.y,dpi(),
                    DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,null,null,main);
            if(display==null)throw new IllegalStateException();
            if(Build.VERSION.SDK_INT>=33)registerReceiver(lock,new IntentFilter(Intent.ACTION_SCREEN_OFF),RECEIVER_NOT_EXPORTED);
            else registerReceiver(lock,new IntentFilter(Intent.ACTION_SCREEN_OFF));
            registered=true;
            overlay=new ReaderOverlay(windowContext,config,this);
            current=this;
            overlay.hide(inStudio);
            ReaderAccess.changed("切到目标应用，点取景图标读屏。收起后黄弧表示等待，绿弧表示回复中，点圆环可查看。");
        }catch(RuntimeException e){
            String reason="未能开启，请检查悬浮窗和屏幕共享权限。";
            finish(reason);
            Toast.makeText(this,reason,Toast.LENGTH_LONG).show();
        }
        return START_NOT_STICKY;
    }
    private boolean permitted(){
        return Settings.canDrawOverlays(this) && getSystemService(PowerManager.class).isInteractive()
                && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }
    private int dpi(){return getResources().getConfiguration().densityDpi;}
    private Point deviceSize(){
        Point p=ReaderOverlay.screenSize(windowContext.getSystemService(WindowManager.class));
        return ReaderFrame.size(p.x,p.y,config.hd);
    }
    @Override public void onConfigurationChanged(Configuration c){
        super.onConfigurationChanged(c);
        if(closed||overlay==null)return;
        overlay.layout();
        if(Build.VERSION.SDK_INT<34)resize(deviceSize());
    }
    private void resize(Point next){
        if(next.equals(size))return;
        size=next;
        if(grabbing && frames!=null)complete("画面尺寸变化，请稳定后再点一次。",false);
        if(display!=null)try{display.resize(size.x,size.y,dpi());}
        catch(RuntimeException e){finish("屏幕尺寸已变化，请重新开启共享。");}
    }
    @Override public void capture(){
        if(closed || grabbing || recognizing || call!=null || inStudio)return;
        if(!permitted()){stop();return;}
        grabbing=true;
        int ticket=++sequence;
        startTime=SystemClock.elapsedRealtime();
        overlay.preparing();
        // Wait for the overlay to leave composition before attaching a fresh, empty reader.
        main.postDelayed(()->attach(ticket),200);
        main.postDelayed(()->{
            if(live(ticket) && grabbing && frames!=null)
                complete("未能取得画面，请确认共享的应用可见且允许截屏。",false);
        },5500);
    }
    private boolean live(int ticket){return !closed && ticket==sequence;}
    private void attach(int ticket){
        if(!live(ticket)||!grabbing)return;
        if(inStudio || !permitted()){stop();return;}
        try{
            frames=ImageReader.newInstance(size.x,size.y,PixelFormat.RGBA_8888,2);
            frames.setOnImageAvailableListener(source->take(source,ticket),main);
            display.setSurface(frames.getSurface());
        }catch(RuntimeException e){complete("无法读取画面，请结束共享后重新开启。",false);}
    }
    private void take(ImageReader source,int ticket){
        if(!live(ticket) || source!=frames || !grabbing)return;
        if(!permitted()){stop();return;}
        if(!visible || inStudio){
            complete("请切回已授权的应用再点悬浮球。",false);
            return;
        }
        Image frame;
        try{frame=source.acquireLatestImage();}
        catch(RuntimeException e){complete("读取画面失败，请重新点按。",false);return;}
        if(frame==null)return;
        // Disconnect immediately. The worker owns this one Image and its reader during encoding.
        frames=null;
        source.setOnImageAvailableListener(null,null);
        try{display.setSurface(null);}catch(RuntimeException e){frame.close();source.close();stop();return;}
        final boolean hd=config.hd;
        main.postDelayed(()->{
            if(live(ticket) && grabbing)complete("处理画面超时，请尝试兼容模式。",false);
        },12000);
        worker.execute(()->{
            try(Image ignored=frame){
                ReaderFrame picture=ReaderFrame.encode(frame,hd);
                main.post(()->submit(ticket,picture));
            }catch(Exception | OutOfMemoryError e){
                main.post(()->{if(live(ticket))complete("画面处理失败，请释放内存或改用兼容模式。",false);});
            }finally{source.close();}
        });
    }
    private void submit(int ticket,ReaderFrame picture){
        if(!live(ticket)||!grabbing)return;
        if(inStudio||!permitted()){stop();return;}
        if(!visible){complete("共享的应用已不可见，本次画面没有发送。",false);return;}
        if(picture==null){
            complete("画面为空或受保护，没有发送。请在允许截图的页面使用。",false);
            return;
        }
        grabbing=false;
        overlay.loading(startTime,picture.label());
        overlay.hide(false);
        if(!config.hd){send(ticket,picture,"");return;}
        recognizing=true;
        Context app=getApplicationContext();
        try{
            OCR.execute(()->{
                String result=ReaderOcr.read(app,picture);
                main.post(()->recognized(ticket,picture,result));
            });
            main.postDelayed(()->recognized(ticket,picture,null),config.localOnly?30000:15000);
        }catch(RejectedExecutionException e){
            complete("上次识字还在结束，请稍后再试。没有发送画面。",false);
        }
    }
    private void recognized(int ticket,ReaderFrame picture,String result){
        // Both timeout and completion come through here. Only one may advance the current capture.
        if(!live(ticket)||!recognizing)return;
        recognizing=false;
        main.removeCallbacksAndMessages(null);
        if(!permitted()){stop();return;}
        if(inStudio || !visible){complete("共享的应用已不可见，本次画面没有发送。",false);return;}
        boolean found=result!=null && !result.isEmpty();
        if(config.localOnly){
            complete(found?result:result==null?"本机识字未完成。请稍后重试，画面没有上传。":
                    "没有识别到清晰文字。请放大需要阅读的部分再试，画面没有上传。",found);
            return;
        }
        send(ticket,picture,result);
    }
    private void send(int ticket,ReaderFrame picture,String reference){
        if(config.localOnly)throw new IllegalStateException();
        overlay.sending(reference);
        VisionCall request=call=new VisionCall(config);
        main.postDelayed(()->{
            if(live(ticket))complete("等待超时，已取消本地请求。服务商可能已经计费。",false);
        },120000);
        worker.execute(()->{
            try{
                String result=request.run(picture,reference,part->main.post(()->{if(live(ticket))overlay.partial(part);}));
                main.post(()->{if(live(ticket) && result!=null)complete(result,true);});
            }catch(VisionCall.Failure e){
                main.post(()->{if(live(ticket))complete(e.getMessage(),false);});
            }catch(Exception | OutOfMemoryError e){
                main.post(()->{if(live(ticket))complete("连接中断。未自动重发，请检查网络和模型设置。",false);});
            }
        });
    }
    @Override public void cancel(){
        if(!closed && recognizing)complete("已取消本机识字，没有发送画面。",false);
        else if(!closed && call!=null)complete("已取消等待。已提交的请求仍可能计费。",false);
    }
    private void invalidate(){
        ++sequence;
        recognizing=false;
        main.removeCallbacksAndMessages(null);
        grabbing=false;
        if(frames!=null){
            try{display.setSurface(null);}catch(RuntimeException ignored){}
            frames.close();frames=null;
        }
        if(call!=null){call.cancel();call=null;}
    }
    private void complete(String value,boolean success){
        if(closed)return;
        invalidate();
        overlay.complete(value,success,Math.max(1,(SystemClock.elapsedRealtime()-startTime+500)/1000));
        overlay.hide(inStudio);
    }
    @Override public void stop(){finish("悬浮识屏已结束。");}
    private void finish(String message){
        if(closed)return;
        closed=true;
        if(this==current)current=null;
        invalidate();
        if(registered){unregisterReceiver(lock);registered=false;}
        if(overlay!=null){overlay.close();overlay=null;}
        if(display!=null){
            try{display.release();}catch(RuntimeException ignored){}
            display=null;
        }
        if(projection!=null){
            projection.unregisterCallback(callback);
            try{projection.stop();}catch(RuntimeException ignored){}
            projection=null;
        }
        config=null;
        worker.shutdown();
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        ReaderAccess.changed(message);
    }
    @Override public void onDestroy(){stop();super.onDestroy();}
}
