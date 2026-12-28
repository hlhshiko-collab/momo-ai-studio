package com.hlhshiko.studio;

/** The first tap on a collapsed result must open it, never request another frame. */
enum ReaderProgress {
    IDLE("点按读取当前屏幕，长按查看回答或结束"),
    WAITING("等待模型回复，点按打开小窗"),
    REPLYING("正在回复，点按查看内容"),
    DONE("回答已完成，点按查看"),
    FAILED("识屏未完成，点按查看原因");

    final String description;
    ReaderProgress(String description){this.description=description;}

    boolean busy(){return this==WAITING || this==REPLYING;}
    boolean tapToRead(){return this==IDLE;}
    ReaderProgress opened(){return busy()?this:IDLE;}
    ReaderProgress finished(boolean success,boolean expanded){
        // Capture errors before a request starts are shown in the panel immediately.
        if(!busy() || expanded)return IDLE;
        return success?DONE:FAILED;
    }
}
