package com.hlhshiko.studio;

import android.graphics.Bitmap;
import android.graphics.Point;
import android.media.Image;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;

/** A single bounded capture. Pixel buffers and the encoded image never go to disk. */
final class ReaderFrame {
    private static final int MAX_EDGE=4096, MAX_PIXELS=5*1024*1024;
    private static final int MAX_BYTES=4*1024*1024;
    final byte[] bytes;
    final String mime;
    final int width,height;

    private ReaderFrame(byte[] bytes,String mime,int width,int height){
        this.bytes=bytes;
        this.mime=mime;
        this.width=width;
        this.height=height;
    }

    String label(){
        return width+"×"+height+" · "+("image/png".equals(mime)?"PNG":"JPEG");
    }

    static Point size(int w,int h,boolean hd){
        if(w<1 || h<1)throw new IllegalArgumentException();
        double scale=Math.min((hd?MAX_EDGE:1920)/(double)Math.max(w,h),
                Math.sqrt(MAX_PIXELS/((double)w*h)));
        // Preserve every pixel on ordinary phone screens, including odd-sized app windows.
        if(scale>=1)return new Point(w,h);
        return new Point(Math.max(1,(int)(w*scale)),Math.max(1,(int)(h*scale)));
    }

    static ReaderFrame encode(Image image,boolean hd) throws IOException {
        Image.Plane plane=image.getPlanes()[0];
        return encode(plane.getBuffer(),image.getWidth(),image.getHeight(),
                plane.getPixelStride(),plane.getRowStride(),hd);
    }

    static ReaderFrame encode(ByteBuffer source,int w,int h,int step,int stride,boolean hd) throws IOException {
        if(w<1 || h<1 || w>MAX_EDGE || h>MAX_EDGE || w*h>MAX_PIXELS || step!=4 || stride<4*w ||
                (long)stride*(h-1)+4*w>source.remaining())throw new IOException();
        ByteBuffer data=source.slice();
        // A page can have text just below the status bar and a white centre.
        // Count light samples only in the interior so system bars alone cannot pass.
        int lo=255,hi=0,lit=0;
        for(int y=h/20;y<h-h/20;y+=Math.max(1,h/240)){
            boolean interior=y>=h/8 && y<h-h/8;
            for(int x=w/16;x<w-w/16;x+=Math.max(1,w/180)){
                int offset=y*stride+x*step;
                int value=((data.get(offset)&255)*3+(data.get(offset+1)&255)*6+(data.get(offset+2)&255))/10;
                if(interior && value>25)lit++;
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
            Buffer target=new Buffer();
            // Only encode alternatives locally. Submit a single image, with its actual MIME type.
            if(hd && target.fits(map,Bitmap.CompressFormat.PNG,100))
                return new ReaderFrame(target.toByteArray(),"image/png",w,h);
            if(target.fits(map,Bitmap.CompressFormat.JPEG,hd?96:92)
                    || target.fits(map,Bitmap.CompressFormat.JPEG,88))
                return new ReaderFrame(target.toByteArray(),"image/jpeg",w,h);
            throw new IOException("Encoded frame too large");
        }finally{map.recycle();}
    }

    /** Drop excess bytes from noisy screens instead of buffering a full oversized PNG. */
    private static final class Buffer extends ByteArrayOutputStream {
        private boolean overflow;
        @Override public void write(byte[] b,int off,int len){
            if(overflow || len>MAX_BYTES-count){overflow=true;return;}
            super.write(b,off,len);
        }
        @Override public void write(int b){
            if(overflow || count>=MAX_BYTES){overflow=true;return;}
            super.write(b);
        }
        boolean fits(Bitmap map,Bitmap.CompressFormat format,int quality){
            reset();
            overflow=false;
            return map.compress(format,quality,this) && !overflow && size()>0;
        }
    }
}
