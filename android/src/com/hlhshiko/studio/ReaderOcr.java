package com.hlhshiko.studio;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import com.googlecode.tesseract.android.ResultIterator;
import com.googlecode.tesseract.android.TessBaseAPI;
import java.io.*;
import java.security.MessageDigest;

/** Runs off the UI thread. The only file written here is the bundled, versioned language model. */
final class ReaderOcr {
    private static final String MODEL="chi_sim.traineddata";
    private static final String HASH="a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730";
    private static final int LIMIT=6000;

    private static synchronized String prepare(Context ctx) throws Exception {
        File root=new File(ctx.getNoBackupFilesDir(),"ocr-"+HASH.substring(0,12));
        File data=new File(root,"tessdata");
        if(!data.isDirectory() && !data.mkdirs())throw new IOException();
        File model=new File(data,MODEL);
        if(!model.isFile() || model.length()!=2469156L){
            File temp=File.createTempFile("language",".tmp",data);
            try{
                MessageDigest digest=MessageDigest.getInstance("SHA-256");
                try(InputStream input=ctx.getAssets().open("ocr/"+MODEL);
                    OutputStream out=new FileOutputStream(temp)){
                    byte[] block=new byte[32768];
                    int n;
                    while((n=input.read(block))!=-1){
                        digest.update(block,0,n);
                        out.write(block,0,n);
                    }
                }
                if(!HASH.equals(new java.math.BigInteger(1,digest.digest()).toString(16))
                        || !temp.renameTo(model))throw new IOException();
            }finally{temp.delete();}
        }
        return root.getAbsolutePath()+"/";
    }

    static String read(Context context,ReaderFrame picture){
        try{
            return recognize(prepare(context),picture.bytes);
        }catch(Exception | LinkageError | OutOfMemoryError e){
            return null; // Local mode reports the failure. Enhanced mode may still submit the image.
        }
    }

    static String recognize(String root,byte[] bytes){
        TessBaseAPI engine=new TessBaseAPI();
        try{
            if(!engine.init(root,"chi_sim",TessBaseAPI.OEM_LSTM_ONLY))return null;
            engine.setPageSegMode(TessBaseAPI.PageSegMode.PSM_SPARSE_TEXT);
            Bitmap page=BitmapFactory.decodeByteArray(bytes,0,bytes.length);
            if(page==null)return null;
            try{
                // Normalise only the OCR copy. Never resample the original request bytes.
                int w=page.getWidth(), h=page.getHeight();
                double scale=Math.min(1.40,Math.min(970.0/Math.min(w,h),Math.sqrt(2700000.0/w/h)));
                Bitmap sample=Bitmap.createScaledBitmap(page,Math.max(1,(int)Math.round(w*scale)),
                        Math.max(1,(int)Math.round(h*scale)),true);
                try{engine.setImage(sample);}finally{if(sample!=page)sample.recycle();}
            }finally{page.recycle();}
            String raw=engine.getUTF8Text();
            if(raw==null || raw.trim().isEmpty())return "";
            // Keep line breaks in sparse pages. Filter low-confidence decorations and status icons.
            ResultIterator lines=engine.getResultIterator();
            if(lines==null)return "";
            int level=TessBaseAPI.PageIteratorLevel.RIL_TEXTLINE;
            StringBuilder text=new StringBuilder();
            try{
                lines.begin();
                do{
                    if(lines.confidence(level)<45)continue;
                    String line=lines.getUTF8Text(level);
                    if(line==null || line.trim().isEmpty())continue;
                    if(text.length()>0)text.append('\n');
                    text.append(line.trim());
                    if(text.length()>LIMIT){
                        int end=Character.isHighSurrogate(text.charAt(LIMIT-1))?LIMIT-1:LIMIT;
                        return text.substring(0,end)+"\n（文字较多，识别结果已截断）";
                    }
                }while(lines.next(level));
            }finally{lines.delete();}
            return text.toString();
        }finally{engine.recycle();}
    }
}
