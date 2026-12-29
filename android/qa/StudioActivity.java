package com.hlhshiko.studio;

// ONLY in the separate, network-disabled QA APK. No grant is synthesized.
// Test the production projection, overlay, formatting, and lifecycle without a WebView or an API account.
import android.app.Activity;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

public final class StudioActivity extends Activity {
    private ReaderAccess reader;
    private static int calls;
    private static boolean installed;
    private TextView status;
    private static final String TAG="ReaderQA";

    static class LocalAnswer extends HttpsURLConnection {
        final ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        LocalAnswer(URL u){super(u);}
        public void connect(){}
        public void disconnect(){}
        public boolean usingProxy(){return false;}
        public String getCipherSuite(){return "";}
        public Certificate[] getLocalCertificates(){return null;}
        public Certificate[] getServerCertificates(){return null;}
        public OutputStream getOutputStream(){return bytes;}
        public int getResponseCode(){return 200;}
        public InputStream getInputStream() throws IOException {
            try{
                JSONObject body=new JSONObject(bytes.toString("UTF-8"));
                JSONArray parts=body.getJSONArray("messages").getJSONObject(0).getJSONArray("content");
                String url=parts.getJSONObject(1).getJSONObject("image_url").getString("url");
                byte[] bytes=Base64.decode(url.split(",")[1],Base64.NO_WRAP);
                BitmapFactory.Options options=new BitmapFactory.Options();
                android.graphics.Bitmap image=BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
                check(image!=null && image.getHeight()>0 && image.getWidth()>0);
                check(url.startsWith("data:"+options.outMimeType+";base64,"));
                calls++;
                String value="模拟回答 "+calls+" · "+image.getWidth()+" × "+image.getHeight();
                image.recycle();
                Log.i(TAG,"Frame accepted #"+calls+" · "+options.outMimeType);
                // Leave time to collapse the card during both phases of a local reply.
                Thread.sleep(3000);
                String event="data: {\"choices\":[{\"delta\":{\"content\":\""+value+"\"}}]}\n\n";
                InputStream end=new ByteArrayInputStream("data: [DONE]\n\n".getBytes("UTF-8")){
                    @Override public int read(byte[] out,int off,int len){
                        if(pos==0)android.os.SystemClock.sleep(3000);
                        return super.read(out,off,len);
                    }
                };
                return new SequenceInputStream(new ByteArrayInputStream(event.getBytes("UTF-8")),end);
            }catch(Exception ex){throw new IOException();}
        }
    }
    static void check(boolean ok){if(!ok)throw new IllegalStateException("Test failed");}
    static JSONObject fixture(String kind,String path)throws Exception{
        return new JSONObject().put("kind",kind).put("model","qa").put("key","offline")
                .put("provider","grsai").put("url","https://grsai.dakka.com.cn/"+path).put("question","QA");
    }
    static String parse(VisionCall request,String answer)throws Exception{
        return request.read(new BufferedReader(new StringReader(answer)),s->{});
    }
    static void tests()throws Exception{
        JSONObject chat=fixture("chat","v1/chat/completions");
        VisionCall first=new VisionCall(new VisionCall.Config(chat));
        JSONObject payload=first.payload("image/png","AAA","");
        check(payload.getJSONArray("messages").length()==1 && !payload.toString().contains("offline"));
        JSONObject photo=payload.getJSONArray("messages").getJSONObject(0).getJSONArray("content")
                .getJSONObject(1).getJSONObject("image_url");
        check(photo.getString("url").equals("data:image/png;base64,AAA") && !photo.has("detail"));
        chat.put("model","gpt-6.3-astra");
        for(boolean hd:new boolean[]{true,false}){
            VisionCall gpt=new VisionCall(new VisionCall.Config(chat.put("hd",hd)));
            JSONArray parts=gpt.payload("image/jpeg","BB","校对文字").getJSONArray("messages").getJSONObject(0).getJSONArray("content");
            check(parts.length()==2 && parts.getJSONObject(0).getString("text").contains("校对文字")==hd);
            check(!parts.getJSONObject(0).getString("text").contains("简短"));
            JSONObject image=parts.getJSONObject(1).getJSONObject("image_url");
            check(image.getString("url").equals("data:image/jpeg;base64,BB"));
            check(hd?"high".equals(image.getString("detail")):!image.has("detail"));
        }
        check("A".equals(parse(first,"{\"choices\":[{\"message\":{\"content\":\"A\"}}]}")));
        check("AB".equals(parse(first,"data: {\"choices\":[{\"delta\":{\"content\":\"A\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"B\"}}]}\n\ndata: [DONE]\n")));
        VisionCall gem=new VisionCall(new VisionCall.Config(fixture("gemini","v1beta/models/qa:streamGenerateContent?alt=sse")));
        check(gem.payload("image/png","AA","识字样例").toString().contains("识字样例"));
        JSONObject inline=gem.payload("image/png","AA","识字样例").getJSONArray("contents").getJSONObject(0)
                .getJSONArray("parts").getJSONObject(1).getJSONObject("inlineData");
        check("image/png".equals(inline.getString("mimeType")) && "AA".equals(inline.getString("data")));
        check("Y".equals(parse(gem,"[{\"candidates\":[{\"content\":{\"parts\":[{\"thought\":true,\"text\":\"X\"},{\"text\":\"Y\"}]}}]}]")));
        VisionCall responses=new VisionCall(new VisionCall.Config(fixture("responses","v1/responses").put("model","gpt-6.3-astra")));
        JSONObject response=responses.payload("image/png","AA","识字样例");
        check(!response.getBoolean("store") && response.toString().contains("识字样例"));
        VisionCall.Config local=new VisionCall.Config(new JSONObject().put("localOnly",true));
        check(local.localOnly && local.url==null && local.hd && !local.customHost());
        try{new VisionCall(local);throw new AssertionError();}catch(IllegalArgumentException expected){}
        JSONObject input=response.getJSONArray("input").getJSONObject(0).getJSONArray("content").getJSONObject(1);
        check("high".equals(input.getString("detail")) && "data:image/png;base64,AA".equals(input.getString("image_url")));
        check("A".equals(parse(responses,"data: {\"type\":\"response.output_text.delta\",\"delta\":\"A\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"output_text\":\"A\"}}\n")));
        for(String url:new String[]{"http://grsaiapi.com/v1/chat/completions","https://example.org/v1/chat/completions","https://grsaiapi.com/v1/chat/completions?x=4"}){
            boolean rejected=false;
            try{new VisionCall.Config(chat.put("url",url));}catch(Exception e){rejected=true;}
            check(rejected);
        }
        ByteBuffer padded=ByteBuffer.allocate(64*272-16);
        check(ReaderFrame.encode(padded,64,64,4,272,true)==null);
        ByteBuffer sparse=ByteBuffer.allocate(360*740*4);
        for(int i=0;i<360*60;i++)sparse.putInt(i*4,-1);
        check(ReaderFrame.encode(sparse,360,740,4,1440,true)==null);
        for(int i=0;i<360*740;i++)sparse.putInt(i*4,-1);
        check(ReaderFrame.encode(sparse,360,740,4,1440,true)==null);
        for(int x=40;x<240;x++)for(int y=64;y<73;y++)sparse.putInt((y*360+x)*4,255);
        check(ReaderFrame.encode(sparse,360,740,4,1440,true)!=null);
        for(int y=0;y<64;y++)for(int x=0;x<64;x++)padded.putInt(y*272+x*4,x<32?-1:0x123456ff);
        ReaderFrame png=ReaderFrame.encode(padded,64,64,4,272,true);
        check(png.mime.equals("image/png") && png.width==64 && png.height==64);
        android.graphics.Bitmap decoded=BitmapFactory.decodeByteArray(png.bytes,0,png.bytes.length);
        check(decoded.getPixel(63,63)==0xff123456 && decoded.getPixel(0,0)==0xffffffff);
        decoded.recycle();
        check(ReaderFrame.encode(padded,64,64,4,272,false).mime.equals("image/jpeg"));
        check(ReaderFrame.size(1080,2400,true).equals(1080,2400));
        check(ReaderFrame.size(1440,3200,true).equals(1440,3200));
        check(ReaderFrame.size(2400,1080,true).equals(2400,1080));
        check(ReaderFrame.size(1080,2400,false).equals(864,1920));
        android.graphics.Point large=ReaderFrame.size(7680,4320,true);
        check(large.x<=4096 && large.x*large.y<=5*1024*1024);
        Log.i(TAG,"PASS protocols / detail / stream / hosts / blank frame / RGBA / PNG / JPEG / dimensions");
    }
    private void testText(){
        try{
            android.graphics.Bitmap page=android.graphics.Bitmap.createBitmap(720,1000,android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas canvas=new android.graphics.Canvas(page);
            canvas.drawColor(android.graphics.Color.WHITE);
            android.graphics.Paint ink=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            ink.setTextSize(32);
            canvas.drawText("校园摄影课程",72,150,ink);
            canvas.drawText("第一章 画面构图与色彩",72,260,ink);
            canvas.drawText("2026",72,380,ink);
            ByteBuffer pixels=ByteBuffer.allocate(page.getByteCount());
            page.copyPixelsToBuffer(pixels);
            pixels.flip();
            page.recycle();
            ReaderFrame input=ReaderFrame.encode(pixels,720,1000,4,720*4,true);
            String text=ReaderOcr.read(getApplicationContext(),input);
            check(text!=null && text.contains("摄影") && text.contains("2026"));
            JSONObject chat=fixture("chat","v1/chat/completions").put("model","gpt-6.3-astra");
            VisionCall client=new VisionCall(new VisionCall.Config(chat));
            JSONObject body=client.payload(input.mime,Base64.encodeToString(input.bytes,Base64.NO_WRAP),text);
            JSONArray parts=body.getJSONArray("messages").getJSONObject(0).getJSONArray("content");
            check(parts.length()==2 && parts.getJSONObject(0).getString("text").contains("摄影"));
            check(parts.getJSONObject(1).getJSONObject("image_url").getString("url").startsWith("data:image/png;"));
            Log.i(TAG,"PASS offline OCR / single PNG plus recognized text / local request guard");
        }catch(Throwable t){Log.e(TAG,"FAIL offline OCR",t);}
    }
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        try{
            if(!installed){
                URL.setURLStreamHandlerFactory(p->"https".equals(p)?new URLStreamHandler(){
                    protected URLConnection openConnection(URL u){return new LocalAnswer(u);}
                }:null);
                installed=true;
            }
            tests();
            new Thread(this::testText).start();
            LinearLayout view=new LinearLayout(this);
            view.setOrientation(LinearLayout.VERTICAL);view.setGravity(Gravity.CENTER);
            status=new TextView(this);
            Button go=new Button(this);go.setText("Test reader");
            view.addView(go);view.addView(status);
            setContentView(view);
            reader=new ReaderAccess(this,msg->{
                String state=msg.optString("state");
                Log.i(TAG,"State "+state+" "+msg.optString("message")+" requests="+calls);
                status.setText(state+" · "+calls);
                if("active".equals(state) && hasWindowFocus())moveTaskToBack(true);
            });
            go.setOnClickListener(v->{
                try{reader.handle(fixture("chat","v1/chat/completions").put("op","readerStart"));}
                catch(Exception e){throw new RuntimeException(e);}
            });
        }catch(Exception e){throw new RuntimeException(e);}
    }
    protected void onStart(){super.onStart();ReaderService.studioVisible(true);}
    public Object onRetainNonConfigurationInstance(){return reader.retain();}
    protected void onStop(){ReaderService.studioVisible(false);super.onStop();}
    protected void onResume(){super.onResume();reader.resume();}
    protected void onPause(){reader.pause();super.onPause();}
    protected void onDestroy(){reader.destroy();super.onDestroy();}
    public void onActivityResult(int request,int code,Intent data){
        super.onActivityResult(request,code,data);reader.result(request,code,data);
    }
    public void onRequestPermissionsResult(int request,String[] perms,int[] results){
        super.onRequestPermissionsResult(request,perms,results);reader.permissions(request);
    }
}
