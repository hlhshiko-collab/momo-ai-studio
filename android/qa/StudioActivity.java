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
                byte[] jpeg=Base64.decode(url.split(",")[1],Base64.NO_WRAP);
                android.graphics.Bitmap image=BitmapFactory.decodeByteArray(jpeg,0,jpeg.length);
                check(image!=null && image.getHeight()>0 && image.getWidth()>0);
                calls++;
                String value="模拟回答 "+calls+" · "+image.getWidth()+" × "+image.getHeight();
                image.recycle();
                Log.i(TAG,"JPEG accepted #"+calls);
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
        JSONObject payload=first.payload("AAA");
        check(payload.getJSONArray("messages").length()==1 && !payload.toString().contains("offline"));
        check("A".equals(parse(first,"{\"choices\":[{\"message\":{\"content\":\"A\"}}]}")));
        check("AB".equals(parse(first,"data: {\"choices\":[{\"delta\":{\"content\":\"A\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"B\"}}]}\n\ndata: [DONE]\n")));
        VisionCall gem=new VisionCall(new VisionCall.Config(fixture("gemini","v1beta/models/qa:streamGenerateContent?alt=sse")));
        check(gem.payload("AA").getJSONArray("contents").getJSONObject(0).getJSONArray("parts").getJSONObject(1).has("inlineData"));
        check("Y".equals(parse(gem,"[{\"candidates\":[{\"content\":{\"parts\":[{\"thought\":true,\"text\":\"X\"},{\"text\":\"Y\"}]}}]}]")));
        VisionCall responses=new VisionCall(new VisionCall.Config(fixture("responses","v1/responses")));
        check(!responses.payload("AA").getBoolean("store"));
        check("A".equals(parse(responses,"data: {\"type\":\"response.output_text.delta\",\"delta\":\"A\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{\"output_text\":\"A\"}}\n")));
        for(String url:new String[]{"http://grsaiapi.com/v1/chat/completions","https://example.org/v1/chat/completions","https://grsaiapi.com/v1/chat/completions?x=4"}){
            boolean rejected=false;
            try{new VisionCall.Config(chat.put("url",url));}catch(Exception e){rejected=true;}
            check(rejected);
        }
        ByteBuffer padded=ByteBuffer.allocate(64*272-16);
        check(ReaderFrame.jpeg(padded,64,64,4,272)==null);
        for(int y=0;y<64;y++)for(int x=0;x<64;x++)padded.putInt(y*272+x*4,x<32?-1:255);
        check(ReaderFrame.jpeg(padded,64,64,4,272).length>100);
        check(ReaderFrame.size(1440,3200).y==1920);
        Log.i(TAG,"PASS protocols / stream / bad hosts / black frame / padded RGBA / resize");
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
