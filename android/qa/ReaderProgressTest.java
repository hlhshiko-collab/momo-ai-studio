package com.hlhshiko.studio;

import static com.hlhshiko.studio.ReaderProgress.*;

/** Plain JVM checks for the tap policy, including a response finishing during a tap. */
public final class ReaderProgressTest {
    static void check(boolean condition){
        if(!condition)throw new AssertionError();
    }
    public static void main(String[] args){
        check(IDLE.tapToRead() && !IDLE.busy());
        check(IDLE.finished(false,false)==IDLE);
        for(ReaderProgress active:new ReaderProgress[]{WAITING,REPLYING}){
            check(active.busy() && !active.tapToRead());
            check(active.opened()==active);
            for(boolean success:new boolean[]{true,false}){
                check(active.finished(success,true)==IDLE);
                ReaderProgress unread=active.finished(success,false);
                check(unread==(success?DONE:FAILED));
                check(!unread.busy() && !unread.tapToRead());
                check(unread.opened()==IDLE && unread.opened().tapToRead());
            }
        }
        System.out.println("PASS waiting / streaming / expanded / unread success and error / read again");
    }
}
