"""Compose an evidence-based narrated walkthrough; provision ffmpeg with the flite filter and Pillow."""
from pathlib import Path
import json,subprocess,sys,tempfile,re
from PIL import Image,ImageDraw,ImageFont,ImageOps
ROOT=Path(__file__).resolve().parents[1];ART=ROOT/"artifacts"
W,H=1280,720
def font(n,bold=False):
    from os import environ
    names=["/usr/share/fonts/truetype/dejavu/DejaVuSans"+("-Bold" if bold else "")+".ttf",str(Path(environ.get("WINDIR","C:/Windows"))/"Fonts"/("arialbd.ttf" if bold else "arial.ttf"))]
    return next((ImageFont.truetype(p,n) for p in names if Path(p).exists()),ImageFont.load_default())
def slides(destination,chapters):
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp);parts=[]
        for i,(title,lines,narration,image) in enumerate(chapters):
            canvas=Image.new("RGB",(W,H),"#f1f4ed");draw=ImageDraw.Draw(canvas)
            draw.rectangle((0,0,W,68),fill="#24493f");draw.text((44,20),"R PACKAGE EXPLORER  /  PHASE 1",fill="white",font=font(22,True))
            draw.text((45,92),title,fill="#183c32",font=font(38,True))
            y=165
            if image:
                im=Image.open(image).convert("RGB");im.thumbnail((1180,390));canvas.paste(im,(48,y));y+=im.height+18
            import textwrap
            for line in lines:
                for wrap in textwrap.wrap(line,95):
                    draw.text((49,y),wrap,font=font(22),fill="#2b473f");y+=31
                y+=9
            canvas.save(work/f"slide{i}.png")
            (work/"voice.txt").write_text(narration,encoding="utf-8")
            cmd=["ffmpeg","-hide_banner","-loglevel","error","-y","-loop","1","-framerate","10","-i",f"slide{i}.png","-f","lavfi","-i","flite=textfile=voice.txt:voice=slt","-af","apad=pad_dur=0.9","-shortest","-c:v","libx264","-preset","veryfast","-threads","2","-pix_fmt","yuv420p","-c:a","aac",f"part{i}.mp4"]
            subprocess.run(cmd,cwd=work,check=True);parts.append("file 'part"+str(i)+".mp4'")
        (work/"parts.txt").write_text("\n".join(parts))
        subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-y","-f","concat","-safe","0","-i","parts.txt","-c","copy","-movflags","+faststart",str(destination.resolve())],cwd=work,check=True)
def final_video():
    def evidence(name):return json.loads((ART/(name+".json")).read_text())
    smoke,crash,fail,versions,bench=[evidence(n) for n in ["smoke","crash","failures","versions","benchmark"]]
    public=evidence("public-documents"); counts={}
    for d in public:counts[d["site"]]=counts.get(d["site"],0)+1
    assert len(counts)==3 and min(counts.values())>=100 and len(bench)==3
    startup=(ART/"startup.txt").read_text(encoding="utf-8-sig").splitlines()
    assert startup,"Capture startup with scripts/finish.ps1"
    chapters=[
      ("Start and sign in",["docker compose up -d --build --scale worker=2",*startup[-2:]],"The Compose command starts the database, worker containers and web application. The interface uses an authenticated session.",ART/"capture/login.png"),
      ("Crawl three public catalogs",[f"{key}: {val} exported documents" for key,val in counts.items()],"The dashboard starts a scoped crawl and shows progress. These counts come from the completed public export.",ART/"capture/dashboard.png"),
      ("Recover an interrupted worker",[f"Job {crash['job']}",f"Killed {crash['killed_worker']}; recovered on {crash['surviving_worker']}",f"Database rows for this job: {crash['saved_rows']}"],"One worker committed the fetch and then was killed before acknowledgement. A different worker retried the same job. Its unique job identifier limited the result to a single database row.",None),
      ("Timeout, throttle and permanent failure",[f"Retry-After observed: {fail['retry_after_seconds']:.2f} seconds",*[f"{r['url']} | {r['attempts']} attempts | {r['error']}" for r in fail['dead_letters']]],"The test server logged the throttled request twice, separated by at least the required delay. A timeout and a permanently unavailable page exhausted their retries and entered the dead letter queue.",None),
      ("Scale the workers",[f"{r['workers']} worker(s): {r['pages']} URLs in {r['seconds']} s, {r['pages_per_minute']} pages/min" for r in bench],"Every benchmark run used the same set of URLs. Worker heartbeats confirmed the requested number of containers before timing began.",None),
      ("Find a package",["Keyword search uses a PostgreSQL full-text index."],"A viewer can select a source, search for a package and follow the highlighted result to its document.",ART/"capture/search.png"),
      ("Inspect a document and its history",[f"Controlled page {versions['id']}: {versions['before']} versions before edit, {versions['changed']} after edit, {versions['unchanged']} after unchanged crawl."],"The document page preserves structured content and its original source. In the controlled recrawl, an edit added one version, unchanged content added none, and the removed page kept its earlier history.",ART/"capture/document.png")
    ]
    slides(ART/"phase1-narrated.mp4",chapters)
if __name__=="__main__":final_video()
