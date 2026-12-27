package com.hlhshiko.studio;

import android.graphics.Bitmap;
import android.graphics.Point;
import android.media.Image;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;

/** One transient, bounded frame. No file or media store access. */
final class ReaderFrame {
    static Point size(int w,int h){
        float scale=Math.min(1f,1920f/Math.max(w,h));
        return new Point(Math.max(2,Math.round(w*scale)&~1),Math.max(2,Math.round(h*scale)&~1));
    }

    static byte[] encode(Image image) throws IOException {
        Image.Plane plane=image.getPlanes()[0];
        return jpeg(plane.getBuffer(),image.getWidth(),image.getHeight(),plane.getPixelStride(),plane.getRowStride());
    }

    static byte[] jpeg(ByteBuffer source,int w,int h,int step,int stride) throws IOException {
        if(w<1 || h<1 || w>1920 || h>1920 || step!=4 || stride<4*w ||
                (long)stride*(h-1)+4*w>source.remaining())throw new IOException();
        ByteBuffer data=source.slice();
        // Blank protected apps can still have a status/navigation bar. Check the interior only.
        int lo=255,hi=0,lit=0;
        for(int y=h/8;y<h-h/8;y+=Math.max(1,h/100)){
            for(int x=w/16;x<w-w/16;x+=Math.max(1,w/100)){
                int offset=y*stride+x*step;
                int value=((data.get(offset)&255)*3+(data.get(offset+1)&255)*6+(data.get(offset+2)&255))/10;
                if(value>25)lit++;
                lo=Math.min(lo,value);
                hi=Math.max(hi,value);
            }
        }
        if(lit<12 || hi-lo<5)return null;
        if(stride!=4*w){
            // Padding after the final row is not guaranteed to be mapped.
            ByteBuffer rows=ByteBuffer.allocate(4*w*h);
            for(int y=0;y<h;y++){
                data.limit(y*stride+4*w);
                data.position(y*stride);
                rows.put(data);
            }
            rows.flip();
            data=rows;
        }
        Bitmap map=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
        try{
            map.copyPixelsFromBuffer(data);
            map.setHasAlpha(false);
            ByteArrayOutputStream target=new ByteArrayOutputStream();
            if(!map.compress(Bitmap.CompressFormat.JPEG,89,target))throw new IOException();
            return target.toByteArray();
        }finally{map.recycle();}
    }
}
