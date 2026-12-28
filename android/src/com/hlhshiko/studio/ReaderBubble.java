package com.hlhshiko.studio;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.widget.ImageButton;

/** Draw inside the original 50 dp hit area. No new overlay or animation service. */
final class ReaderBubble extends ImageButton {
    private static final int GOLD=0xffffd58a, MINT=0xff85f6cb, CORAL=0xffffb698;
    private final Paint stroke=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint label=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring=new RectF();
    private final float dp;
    private ReaderProgress phase=ReaderProgress.IDLE;
    private long started, lastSecond=-1;
    private String elapsed="";
    private final Runnable tick=this::invalidate;

    ReaderBubble(Context ctx){
        super(ctx);
        dp=getResources().getDisplayMetrics().density;
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeWidth(2.7f*dp);
        label.setTextAlign(Paint.Align.CENTER);
        label.setTypeface(Typeface.DEFAULT_BOLD);
        label.setColor(Color.WHITE);
        setContentDescription(phase.description);
    }
    ReaderProgress phase(){return phase;}
    void begin(long startTime){
        started=startTime;
        lastSecond=-1;
        show(ReaderProgress.WAITING);
    }
    void show(ReaderProgress next){
        if(phase==next)return;
        phase=next;
        setContentDescription(next.description);
        removeCallbacks(tick);
        invalidate();
    }
    @Override public void onVisibilityAggregated(boolean visible){
        super.onVisibilityAggregated(visible);
        if(!visible)removeCallbacks(tick);
        else if(phase.busy())invalidate();
    }
    @Override protected void onDetachedFromWindow(){
        removeCallbacks(tick);
        super.onDetachedFromWindow();
    }
    @Override protected void onDraw(Canvas canvas){
        if(phase==ReaderProgress.IDLE){super.onDraw(canvas);return;}
        float cx=getWidth()/2f, cy=getHeight()/2f, radius=Math.min(cx,cy)-3.4f*dp;
        if(phase.busy()){
            long ms=Math.max(0,SystemClock.elapsedRealtime()-started);
            boolean moving=ValueAnimator.areAnimatorsEnabled();
            boolean waiting=phase==ReaderProgress.WAITING;
            stroke.setColor(0x47ffffff);
            canvas.drawCircle(cx,cy,radius,stroke);
            ring.set(cx-radius,cy-radius,cx+radius,cy+radius);
            stroke.setColor(waiting?GOLD:MINT);
            // The API has no total token count. Arc length signals phase only.
            float angle=moving?(ms%1600)*360f/1600:0;
            canvas.drawArc(ring,angle-90,waiting?88:216,false,stroke);
            if(ms/1000!=lastSecond){
                lastSecond=ms/1000;
                elapsed=lastSecond+"s";
                label.setTextSize((lastSecond<100?14:12)*dp);
            }
            canvas.drawText(elapsed,cx,cy-(label.ascent()+label.descent())/2,label);
            removeCallbacks(tick);
            if(isShown() && getWindowVisibility()==VISIBLE)postDelayed(tick,moving?33:1000-ms%1000);
            return;
        }
        boolean done=phase==ReaderProgress.DONE;
        stroke.setColor(done?MINT:CORAL);
        canvas.drawCircle(cx,cy,radius,stroke);
        stroke.setColor(done?Color.WHITE:CORAL);
        if(done){
            canvas.drawLine(cx-8*dp,cy,cx-2*dp,cy+6*dp,stroke);
            canvas.drawLine(cx-2*dp,cy+6*dp,cx+9*dp,cy-6*dp,stroke);
        }else{
            canvas.drawLine(cx,cy-8*dp,cx,cy+2*dp,stroke);
            canvas.drawPoint(cx,cy+8*dp,stroke);
        }
    }
}
