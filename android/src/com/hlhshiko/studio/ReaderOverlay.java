package com.hlhshiko.studio;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;

/** One bounded window. No full-screen touch layer, no keyboard focus or synthetic input. */
final class ReaderOverlay {
    interface Actions {
        void capture();
        void stop();
        void cancel();
    }
    private static final int GREEN=0xff096954, INK=0xff152e28, MINT=0xffe5f5ee, GRAY=0xff557068;
    private final Context ctx;
    private final Actions actions;
    private final WindowManager windows;
    private final WindowManager.LayoutParams params;
    private final FrameLayout root;
    private final LinearLayout card;
    private final ReaderBubble bubble;
    private final TextView heading, text, copy, read, frameInfo, toggle;
    private final ScrollView scroll;
    private final int slop;
    private boolean attached, expanded, right=true, hidden;
    private int w,h;
    private float anchor=.51f;
    private String answer="",original="",title="",message="";
    private boolean showingOriginal;
    private final boolean localOnly,enhanced;
    private int originalY,answerY;
    private final Runnable resetCopy=this::updateCopy;

    ReaderOverlay(Context context,VisionCall.Config config,Actions actions){
        this.ctx=context;
        localOnly=config.localOnly;
        enhanced=config.hd;
        this.actions=actions;
        windows=ctx.getSystemService(WindowManager.class);
        slop=ViewConfiguration.get(ctx).getScaledTouchSlop();
        // Allow normal system screenshots of our own window. ReaderService separately
        // hides it before a user-requested capture, so it never needs a secure surface.
        params=new WindowManager.LayoutParams(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
        params.gravity=Gravity.TOP|Gravity.LEFT;
        params.setTitle("AI Studio · 悬浮识屏");
        root=new FrameLayout(ctx);
        root.setElevation(dp(6));
        root.setFilterTouchesWhenObscured(true);
        bubble=new ReaderBubble(ctx);
        bubble.setImageResource(R.drawable.reader);
        bubble.setScaleType(ImageView.ScaleType.CENTER);
        bubble.setPadding(0,0,0,0);
        bubble.setBackground(rounded(GREEN,27));
        bubble.setOnClickListener(v->{if(bubble.phase().tapToRead())actions.capture();else expand(true);});
        bubble.setOnLongClickListener(v->{expand(true);return true;});
        drag(bubble,true);
        root.addView(bubble, new FrameLayout.LayoutParams(-1,-1));

        card=new LinearLayout(ctx);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(rounded(Color.WHITE,21));
        card.setPadding(dp(14),dp(5),dp(14),dp(12));
        root.addView(card,new FrameLayout.LayoutParams(-1,-1));
        LinearLayout top=new LinearLayout(ctx);
        top.setGravity(Gravity.CENTER_VERTICAL);
        heading=label("悬浮识屏",16,GREEN,true);
        heading.setSingleLine();
        heading.setEllipsize(TextUtils.TruncateAt.END);
        top.addView(heading,new LinearLayout.LayoutParams(0,-1,1));
        drag(heading,false);
        toggle=button("查看原文",GREEN,Color.WHITE,this::switchText);
        toggle.setVisibility(View.GONE);
        top.addView(toggle,dp(78),-1);
        top.addView(button("收起",GREEN,Color.WHITE,()->expand(false)),dp(52),-1);
        card.addView(top,-1,dp(44));
        LinearLayout metadata=new LinearLayout(ctx);
        metadata.setGravity(Gravity.CENTER_VERTICAL);
        TextView source=label(config.provider+"  ·  "+config.model,12,GRAY,false);
        source.setSingleLine();
        source.setEllipsize(TextUtils.TruncateAt.END);
        metadata.addView(source,new LinearLayout.LayoutParams(0,-1,1));
        frameInfo=label("",11,GREEN,false);
        frameInfo.setPadding(dp(6),0,0,0);
        frameInfo.setSingleLine();
        metadata.addView(frameInfo,-2,-1);
        card.addView(metadata,-1,dp(23));
        scroll=new ScrollView(ctx);
        scroll.setVerticalScrollBarEnabled(true);
        scroll.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
        text=label("",15,INK,false);
        text.setLineSpacing(dp(4),1f);
        text.setPadding(0,dp(7),0,dp(9));
        scroll.addView(text,new ScrollView.LayoutParams(-1,-2));
        card.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout bottom=new LinearLayout(ctx);
        bottom.setGravity(Gravity.CENTER_VERTICAL);
        TextView stop=button("结束",0xff994839,0xfffff1ed,actions::stop);
        stop.setContentDescription("结束识屏和屏幕共享");
        bottom.addView(stop,new LinearLayout.LayoutParams(0,-1,1));
        copy=button("复制",GREEN,MINT,this::copy);
        LinearLayout.LayoutParams mid=new LinearLayout.LayoutParams(0,-1,1);
        mid.setMargins(dp(7),0,dp(7),0);
        bottom.addView(copy,mid);
        read=button("读取画面",Color.WHITE,GREEN,()->{if(bubble.phase().busy())actions.cancel();else actions.capture();});
        bottom.addView(read,new LinearLayout.LayoutParams(0,-1,1.5f));
        card.addView(bottom,-1,dp(44));
        String help=localOnly?"本机识字\n\n点取景图标提取当前画面的简体中文。不上传，不保存截图。请核对可能的错字。":
                "本次问题\n"+config.question+"\n\n点取景图标发送一张画面，图文增强会附带识别文字。收起后，黄弧表示等待，绿弧表示正在回复。点圆环查看，不会重复发送。请避开密码、支付和私人消息。";
        text.setText(help);
        copy.setEnabled(false);
        copy.setAlpha(.5f);
        layout();
        hide(true);
        windows.addView(root,params);
        attached=true;
    }
    private int dp(int v){return Math.round(v*ctx.getResources().getDisplayMetrics().density);}
    private GradientDrawable rounded(int color,int radius){
        GradientDrawable bg=new GradientDrawable();
        bg.setCornerRadius(dp(radius));bg.setColor(color);return bg;
    }
    private TextView label(String value,int size,int color,boolean bold){
        TextView t=new TextView(ctx);
        t.setText(value);t.setTextSize(size);t.setTextColor(color);t.setGravity(Gravity.CENTER_VERTICAL);
        if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }
    private TextView button(String name,int color,int background,Runnable click){
        TextView b=label(name,14,color,true);
        b.setGravity(Gravity.CENTER);
        b.setBackground(rounded(background,13));
        b.setOnClickListener(v->click.run());
        return b;
    }
    private void updateCopy(){
        boolean enabled=showingOriginal || !answer.isEmpty();
        copy.setEnabled(enabled);
        copy.setAlpha(enabled?1:.5f);
        copy.setText(showingOriginal?"复制原文":"复制");
    }
    private void switchText(){
        if(original.isEmpty())return;
        if(showingOriginal)originalY=scroll.getScrollY();else answerY=scroll.getScrollY();
        showingOriginal=!showingOriginal;
        toggle.setText(showingOriginal?"查看回答":"查看原文");
        heading.setText(showingOriginal?"本机识字 · 请核对":title);
        text.setText(showingOriginal?original:message);
        copy.removeCallbacks(resetCopy);
        updateCopy();
        scroll.post(()->scroll.scrollTo(0,showingOriginal?originalY:answerY));
    }
    private void copy(){
        String value=showingOriginal?original:answer;
        if(value.isEmpty())return;
        try{
            ctx.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("AI Studio",value));
            copy.setText("已复制");
            copy.removeCallbacks(resetCopy);
            copy.postDelayed(resetCopy,1400);
        }catch(RuntimeException e){Toast.makeText(ctx,"无法写入剪贴板",Toast.LENGTH_SHORT).show();}
    }
    private void drag(View handle,boolean ball){
        handle.setOnTouchListener(new View.OnTouchListener(){
            int x,y;
            float downX,downY;
            boolean moved,held;
            final Runnable hold=()->{
                if(ball && !moved && !hidden && attached){
                    held=true;
                    handle.performLongClick();
                }
            };
            @Override public boolean onTouch(View v,MotionEvent e){
                int action=e.getActionMasked();
                if(action==MotionEvent.ACTION_DOWN){
                    x=params.x;y=params.y;downX=e.getRawX();downY=e.getRawY();
                    moved=false;held=false;
                    if(ball)v.postDelayed(hold,ViewConfiguration.getLongPressTimeout());
                    return true;
                }
                int dx=Math.round(e.getRawX()-downX),dy=Math.round(e.getRawY()-downY);
                if(action==MotionEvent.ACTION_POINTER_DOWN){v.removeCallbacks(hold);held=true;}
                if(action==MotionEvent.ACTION_MOVE && !held){
                    if(!moved && Math.hypot(dx,dy)>slop){moved=true;v.removeCallbacks(hold);}
                    if(moved){
                        params.x=bound(x+dx,w-params.width);
                        params.y=bound(y+dy,h-params.height);
                        update();
                    }
                } else if(action==MotionEvent.ACTION_UP || action==MotionEvent.ACTION_CANCEL){
                    v.removeCallbacks(hold);
                    if(moved){
                        right=params.x+params.width/2>=w/2;
                        anchor=(float)params.y/Math.max(1,h-params.height);
                        if(ball)layout();
                    }else if(ball && !held && action==MotionEvent.ACTION_UP && Math.hypot(dx,dy)<=slop){
                        // A delayed UI thread must not turn a long press into a billable tap.
                        if(e.getEventTime()-e.getDownTime()>=ViewConfiguration.getLongPressTimeout())v.performLongClick();
                        else v.performClick();
                    }
                }
                return true;
            }
        });
    }
    private int bound(int n,int max){return Math.max(0,Math.min(n,max));}
    void layout(){
        Point screen=screenSize(windows);
        w=screen.x;
        h=screen.y;
        if(Build.VERSION.SDK_INT>=30){
            android.graphics.Insets padding=windows.getMaximumWindowMetrics().getWindowInsets()
                    .getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            w-=padding.left+padding.right;h-=padding.top+padding.bottom;
        }else h-=dp(72);
        int margin=dp(expanded?9:5);
        params.width=Math.min(dp(expanded?350:50),Math.max(dp(48),w-2*margin));
        params.height=Math.min(dp(expanded?320:50),Math.max(dp(48),h-2*margin));
        params.x=right?w-params.width-margin:margin;
        params.y=bound(Math.round(anchor*(h-params.height)),h-params.height);
        card.setVisibility(expanded?View.VISIBLE:View.GONE);
        bubble.setVisibility(expanded?View.GONE:View.VISIBLE);
        update();
    }
    static Point screenSize(WindowManager wm){
        if(Build.VERSION.SDK_INT>=30){
            android.graphics.Rect bounds=wm.getMaximumWindowMetrics().getBounds();
            return new Point(bounds.width(),bounds.height());
        }
        Point out=new Point();wm.getDefaultDisplay().getRealSize(out);return out;
    }
    private void update(){
        if(attached)try{windows.updateViewLayout(root,params);}
        catch(RuntimeException e){root.post(actions::stop);}
    }
    void hide(boolean value){
        hidden=value;
        root.setVisibility(hidden?View.INVISIBLE:View.VISIBLE);
    }
    private void expand(boolean state){
        if(state)bubble.show(bubble.phase().opened());
        expanded=state;layout();
    }
    void preparing(){
        hide(true);
        frameInfo.setText("");
        answer=message=original=title="";
        showingOriginal=false;
        originalY=answerY=0;
        toggle.setVisibility(View.GONE);
        toggle.setText("查看原文");
        copy.removeCallbacks(resetCopy);
        updateCopy();
        text.setText("");
        scroll.scrollTo(0,0);
    }
    private void showAnswer(String label,String content){
        title=label;
        message=content;
        if(!showingOriginal){
            heading.setText(title);
            text.setText(message);
        }
    }
    void loading(long startTime,String imageLabel){
        bubble.begin(startTime);
        frameInfo.setText(imageLabel);
        if(enhanced)showAnswer("本机识字中…",localOnly?"正在手机上识别文字，画面不会上传。":
                "正在提取小字，随后将图片和识别文字一同发送。现在取消不会发出请求。");
        read.setText("取消");
        expand(true);
    }
    void sending(String reference){
        original=reference==null?"":reference;
        toggle.setVisibility(original.isEmpty()?View.GONE:View.VISIBLE);
        String info=!enhanced?"正在发送本次画面。":!original.isEmpty()?"已提取 "+original.length()+" 字，可点「查看原文」核对。":
                reference==null?"本机识字未完成，已改用图片提问。":"未识别到清晰文字，已改用图片提问。";
        showAnswer("等待模型回复…",info+"收起后可看进度和用时。");
    }
    void partial(String content){
        if(!bubble.phase().busy() || content.isEmpty())return;
        if(bubble.phase()==ReaderProgress.WAITING)bubble.show(ReaderProgress.REPLYING);
        showAnswer("正在回复…",content);
    }
    void complete(String content,boolean success,long seconds){
        bubble.show(bubble.phase().finished(success,expanded));
        answer=success?content:"";
        showAnswer(success?(localOnly?"本机识字":"识屏回答")+" · "+seconds+" 秒":"识屏提示",content);
        if(!showingOriginal)updateCopy();
        read.setText("再读一次");
        if(!expanded && bubble.phase()==ReaderProgress.IDLE)expand(true);
        if(!success && !showingOriginal)scroll.scrollTo(0,0);
    }
    void close(){
        if(!attached)return;
        attached=false;
        copy.removeCallbacks(resetCopy);
        text.setText("");
        answer=message=original=title="";
        try{windows.removeViewImmediate(root);}catch(RuntimeException ignored){}
    }
}
