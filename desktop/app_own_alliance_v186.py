from __future__ import annotations
import json
import re
import time
import threading
from tkinter import filedialog, ttk
from pathlib import Path
from typing import Any
import customtkinter as ctk
from app import Colors
from app_direct_glory_v185 import App as PreviousApp
from capture import decode_response
from cloud import CloudClient
from own_alliance import ALLIANCE_ID, METRICS, cloud_roster, game_sunday, is_36c_sync_endpoint, roster_members, usable_profile, observation, with_history, write_exports, import_mining_jsonl
from utils import APP_DATA_DIR, SESSIONS_DIR, utc_now

class App(PreviousApp):
    """Validated alliance capture and the 36C roster and Growth sync."""
    def page(self, key: str, title: str, subtitle: str) -> Any:
        page = ctk.CTkScrollableFrame(self.content, fg_color="transparent")
        # Native scrollbar.set does not call update_idletasks recursively as
        # CTk 5.2.2 does. Multiple page canvases can otherwise trap Windows layout.
        page._scrollbar.destroy()
        page._scrollbar=ttk.Scrollbar(page._parent_frame,orient="vertical",command=page._parent_canvas.yview)
        page._parent_canvas.configure(yscrollcommand=page._scrollbar.set)
        page._create_grid()
        page.grid(row=0,column=0,sticky="nsew",padx=20,pady=16)
        page.grid_remove()
        self.pages[key] = page
        ctk.CTkLabel(page,text=title,font=(self.font,28,"bold"),text_color=Colors.TEXT).pack(anchor="w")
        ctk.CTkLabel(page,text=subtitle,wraplength=650,justify="left",text_color=Colors.MUTED).pack(anchor="w",pady=(2,16))
        def apply_wrap() -> None:
            page._own_wrap_job=None
            width=max(220,page._parent_canvas.winfo_width()-30)
            if getattr(page,"_own_wrap_width",None)==width:
                return
            page._own_wrap_width=width
            for label in self._walk(page):
                if isinstance(label,ctk.CTkLabel) and label.cget("wraplength")!=width:
                    label.configure(wraplength=width)
        def wrap(event: Any) -> None:
            if getattr(page,"_own_wrap_job",None) is not None:
                page.after_cancel(page._own_wrap_job)
            page._own_wrap_job=page.after(100,apply_wrap)
        page._parent_canvas.bind("<Configure>",wrap,add="+")
        return page

    def __init__(self) -> None:
        self.own_active=False
        self.own_cloud_busy=False
        self.own_generation=0
        super().__init__()
        self.title("Alliance Tracker 1.8.8 · 36C Roster & Growth")
        self.direct_previous_button.configure(text="PULL + SYNC DUEL / 36C GROWTH")
        panel=ctk.CTkFrame(self.pages["overview"],fg_color=Colors.PANEL)
        panel.pack(fill="x",pady=(0,14),before=self.overview_log)
        opener=ctk.CTkButton(panel,text="ALLIANCE POWER / ROSTER · LOCAL ONLY",command=lambda:self.show("power"))
        opener.pack(fill="x",padx=14,pady=14)
        self.nav["power"]=opener
        page=self.page("power","Alliance Power / Roster","Local captures and exports. No website upload and no private messages are sent.")
        ctk.CTkLabel(page,text="Monitored alliance ID (exact identity)",text_color=Colors.MUTED).pack(anchor="w")
        self.own_alliance_entry=ctk.CTkEntry(page)
        self.own_alliance_entry.pack(fill="x",pady=6)
        self.own_alliance_entry.insert(0,self.config.values.get("configuredAllianceId",ALLIANCE_ID))
        self.own_pull=ctk.CTkButton(page,text="PULL ROSTER + POWER · SAVE LOCALLY",command=self._own_start)
        self.own_pull.pack(fill="x",pady=6)
        ctk.CTkButton(page,text="Stop and save partial session",command=lambda:self._own_finish("Stopped by user")).pack(fill="x",pady=6)
        ctk.CTkButton(page,text="Show latest saved power capture",command=self._own_load_latest).pack(fill="x",pady=6)
        ctk.CTkButton(page,text="Import mining JSONL · local only",command=self._own_import).pack(fill="x",pady=6)
        self.own_status=ctk.CTkLabel(page,text="Ready. Keep Last Z active while capturing.",wraplength=650,justify="left")
        self.own_status.pack(fill="x",pady=8)
        self.own_report=ctk.CTkTextbox(page,height=440,wrap="none",font=("Consolas",12))
        self.own_report.pack(fill="both",expand=True,pady=8)
        self.own_report.configure(state="disabled")
        self._own_load_latest()

    def _direct_sync_done(self, session_id: str, result: dict[str, Any], marked: int) -> None:
        super()._direct_sync_done(session_id, result, marked)
        endpoint = str(self.config.values.get("cloudEndpoint") or "").strip()
        if is_36c_sync_endpoint(endpoint):
            self._set_direct_status("Duel synced. Reading the current 36C roster and Sunday Growth when due.", Colors.ACCENT)
            self._own_start(sync_endpoint=endpoint)

    def _start_pull_and_sync(self) -> None:
        if self.own_active or self.own_cloud_busy:
            self._set_direct_status("Wait for the 36C roster sync to finish.", Colors.MUTED)
            return
        super()._start_pull_and_sync()

    def _own_start(self, sync_endpoint: str | None = None) -> None:
        if self.session_id or self.direct_duel_active or self.own_active or self.own_cloud_busy:
            self.own_status.configure(text="Another capture is active. Finish it first.")
            return
        aid=ALLIANCE_ID if sync_endpoint else self.own_alliance_entry.get().strip()
        if not re.fullmatch(r"[a-fA-F0-9]{32}",aid):
            self.own_status.configure(text="Enter an exact 32-character alliance ID.")
            return
        if not sync_endpoint:
            self.config.values["configuredAllianceId"]=aid
            self.config.save()
        self.own_sync_endpoint=sync_endpoint
        self.own_sync_token=str(self.config.values.get("uploadToken") or "").strip()
        self.own_generation+=1
        self.own_active=True
        self.own_retry_pass=False
        self.own_aid=aid
        self.own_phase="attach"
        self.own_started=time.monotonic()
        self.own_session=""
        self.own_members=[]
        self.own_profiles={}
        self.own_pending=[]
        self.own_retries=[]
        self.own_roster=None
        self.own_request_ids=set()
        self.own_pull.configure(state="disabled")
        self._set_direct_buttons(False)
        if not (self.capture.state.ready and self.capture.state.attached):
            self.attach()
        generation=self.own_generation
        self.after(100,lambda:self._own_tick(generation))

    def _own_queue(self,command: str,ids: list[str]) -> None:
        script=self.capture.state.script
        if script is None:
            raise RuntimeError("Game capture bridge detached.")
        self.own_boundary=utc_now()
        result=dict(script.exports_sync.queue_own_alliance_read(command,ids) or {})
        if not isinstance(result.get("requestId"),int):
            raise RuntimeError("Read queue did not acknowledge the request.")
        self.own_request_ids.add(result["requestId"])
        self.write(f"Own alliance: queued {command}, {len(ids)} identities; alliance {self.own_aid}")

    def _own_tick(self,generation: int) -> None:
        if not self.own_active or generation!=self.own_generation:
            return
        try:
            now=time.monotonic()
            if self.own_phase=="attach":
                if self.capture.state.ready and self.capture.state.attached:
                    self.capture.capture_all_responses=True
                    self.own_session=self.store.start_session("Own Alliance Power Local")
                    self.session_id=self.own_session
                    self.capture.start()
                    self.own_phase="roster"
                    self.own_attempt=1
                    self._own_queue("al.rank",[self.own_aid])
                    self.own_deadline=now+15
                elif now-self.own_started>30:
                    raise RuntimeError("Game attachment timed out. Keep Last Z open and active.")
            elif not self.capture.state.attached or not self.capture.state.capturing or self.session_id!=self.own_session:
                raise RuntimeError("Capture stopped or detached.")
            elif self.own_phase=="roster":
                if self.own_roster is not None:
                    if self.own_sync_endpoint and not game_sunday(self.own_roster_at):
                        self._own_finish("Roster ready")
                        return
                    self.own_remaining=[m["uid"] for m in self.own_members]
                    self.own_phase="profiles"
                    self._own_batch()
                elif now>=self.own_deadline:
                    if self.own_attempt>=2:
                        raise RuntimeError("No validated roster response after two attempts; last good capture retained.")
                    self.own_attempt+=1
                    self._own_queue("al.rank",[self.own_aid])
                    self.own_deadline=now+15
            elif self.own_phase=="profiles" and (not self.own_pending or now>=self.own_deadline):
                self.own_retries.extend(self.own_pending)
                self.own_pending=[]
                self.own_phase="pacing"
                self.own_deadline=now+.5
            elif self.own_phase=="pacing" and now>=self.own_deadline:
                self.own_phase="profiles"
                self._own_batch()
            if not self.own_active:
                return
            self.own_status.configure(text=f"Local capture · {self.own_phase} · {sum(p['status']=='found' for p in self.own_profiles.values())}/{len(self.own_members)} profiles")
        except Exception as exc:
            self._own_finish(str(exc))
            return
        if self.own_active:
            self.after(100,lambda:self._own_tick(generation))

    def _own_batch(self) -> None:
        if not self.own_remaining:
            if self.own_retries and not getattr(self,"own_retry_pass",False):
                self.own_remaining=list(dict.fromkeys(self.own_retries))
                self.own_retries=[]
                self.own_retry_pass=True
            else:
                self._own_finish("Profile requests finished")
                return
        ids,self.own_remaining=self.own_remaining[:20],self.own_remaining[20:]
        self.own_pending=list(ids)
        self._own_queue("get.new.user.info",ids)
        for uid in ids:
            previous=self.own_profiles.get(uid,{})
            self.own_profiles[uid]={"lookupCommand":"get.new.user.info","requestedUid":uid,"status":previous.get("status","no_response"),"attempts":previous.get("attempts",0)+1,"requestedAt":previous.get("requestedAt",self.own_boundary),"profile":previous.get("profile")}
        self.own_deadline=time.monotonic()+4

    def handle(self,kind: str,payload: Any) -> None:
        super().handle(kind,payload)  # Existing recorder saves the full raw response first.
        if not self.own_active:
            return
        if kind=="direct-duel-error" and isinstance(payload,dict) and payload.get("requestId") in self.own_request_ids:
            self._own_finish("Read request failed: "+str(payload.get("error")))
        if kind!="response" or self.own_phase not in {"roster","profiles"}:
            return
        try:
            command,sequence,at,decoded=decode_response(payload)
            if at<self.own_boundary:
                return
            if self.own_phase=="roster" and command=="al.rank":
                members=roster_members(decoded,self.own_aid)
                if len(members)>500:
                    raise ValueError("Unexpected roster size; capture rejected.")
                self.own_roster_at=at
                self.own_roster=decoded
                self.own_members=members
                self.own_retry_pass=False
            elif command=="get.new.user.info" and isinstance(decoded,dict):
                uid=decoded.get("uid")
                if uid not in self.own_pending:
                    return
                good=usable_profile(uid,decoded)
                self.own_profiles[uid].update(status="found" if good else "incomplete_response",responseAt=at,responseSequence=sequence,profile=decoded)
                if good:
                    self.own_pending.remove(uid)
        except (ValueError,TypeError,KeyError) as exc:
            self.write("Own alliance response rejected: "+str(exc))

    def _own_finish(self,reason: str) -> None:
        if not self.own_active:
            return
        if getattr(self,"own_importing",False):
            self.own_status.configure(text="Import is finishing; please wait.")
            return
        self.own_active=False
        self.own_generation+=1
        sid=getattr(self,"own_session","")
        cloud_payload=None
        self.own_status.configure(text=reason)
        try:
            script=self.capture.state.script
            if script is not None:
                try: script.exports_sync.cancel_own_alliance_reads(list(self.own_request_ids))
                except Exception as error: self.write("Queued-read cancellation unavailable: "+str(error))
            if self.capture.state.capturing and self.session_id==sid:
                self.capture.stop()
            if sid:
                if self.own_roster is not None:
                    snapshot=observation(self.own_aid,utc_now(),self.own_members,self.own_profiles)
                    history=APP_DATA_DIR/"power-history"
                    history.mkdir(parents=True,exist_ok=True)
                    prior=[]
                    for path in history.glob("*.json"):
                        try:
                            prior.append(json.loads(path.read_text(encoding="utf-8")))
                        except (ValueError,OSError):
                            self.write("Unreadable power history retained: "+str(path))
                    snapshot["captureReason"]=reason
                    snapshot["rosterObservedAt"]=self.own_roster_at
                    with_history(snapshot,prior)
                    write_exports(SESSIONS_DIR/sid/"power",snapshot,self.own_profiles,self.own_roster)
                    (history/(sid+".json")).write_text(json.dumps(snapshot,ensure_ascii=False),encoding="utf-8")
                    self._own_display(snapshot)
                    if self.own_sync_endpoint and reason in {"Roster ready", "Profile requests finished"}:
                        cloud_payload=cloud_roster(snapshot)
                self.store.stop_session(sid)
                package=self.store.package(sid)
                self.own_status.configure(text=f"{reason}. Local ZIP: {package}")
                self.refresh_sessions()
        except Exception as exc:
            self.own_status.configure(text=f"Capture saved where possible; export needs review: {exc}")
        finally:
            if self.session_id==sid:
                self.session_id=None
            self.capture.capture_all_responses=False
            self.own_pull.configure(state="normal")
            self._set_direct_buttons(True)
        if cloud_payload:
            self._own_publish(cloud_payload)
        elif self.own_sync_endpoint:
            self._set_direct_status("Duel synced. Roster and Growth were not uploaded: "+reason, Colors.DANGER)

    def _own_publish(self, payload: dict) -> None:
        endpoint, token = self.own_sync_endpoint, self.own_sync_token
        self.own_cloud_busy=True
        self.own_pull.configure(state="disabled")
        self._set_direct_buttons(False)

        def finish(message: str, ok: bool) -> None:
            self.own_cloud_busy=False
            self.own_pull.configure(state="normal")
            self._set_direct_buttons(True)
            self.own_status.configure(text=message)
            self._set_direct_status(message, Colors.SUCCESS if ok else Colors.DANGER)
            self._append_direct_summary([message])

        def upload() -> None:
            try:
                result=CloudClient(endpoint, token).upload([payload])
                if result.get("rosterUpdated"):
                    detail=f"{result['rosterCount']} roster members synced."
                else:
                    detail=result.get("reason") or "The roster is already current."
                if result.get("gameSunday"):
                    detail += (" Sunday Growth updated." if result.get("growthUpdated") else
                               " Sunday Growth was unchanged; a newer or usable capture is needed.")
                self.after(0,lambda message="Duel synced. "+detail:finish(message,True))
            except Exception as exc:
                self.after(0,lambda message=f"Duel synced. Roster/Growth upload failed; the capture is saved locally: {exc}":finish(message,False))

        threading.Thread(target=upload,daemon=True).start()

    def _own_load_latest(self) -> None:
        aid=self.own_alliance_entry.get().strip()
        candidates=[]
        for path in (APP_DATA_DIR/"power-history").glob("*.json"):
            try:
                data=json.loads(path.read_text(encoding="utf-8"))
                if data.get("configuredAllianceId")==aid:
                    candidates.append(data)
            except (ValueError,OSError):
                continue
        if candidates:
            self._own_display(max(candidates,key=lambda s:s["capturedAt"]))

    def _own_display(self,snapshot: dict) -> None:
        c=snapshot["coverage"]
        lines=[f"Alliance {snapshot['configuredAllianceId']} | {snapshot['capturedAt']}",f"Roster {c['roster']} | Profiles {c['profiles']} | Migration coverage {c['migrationPower']} | Mismatches {c['membershipMismatches']}","Roster completeness unverified. Positions are calculated within known migration values.","Missing values are unknown, not zero. Raw source fields are included in the ZIP.",""]
        header=["Migration position","Name","UID","Role","Roster power",*METRICS,"Status"]
        lines.append("\t".join(header))
        rows=sorted(snapshot["members"],key=lambda r:(r.get("migrationPosition",9999),r["uid"]))
        for r in rows:
            cells=[r.get("migrationPosition"),r["name"],r["uid"],r["allianceRole"],r["rosterPower"],*[r["metrics"][k] for k in METRICS],r["profileStatus"]+(" / alliance changed" if r["membershipMismatch"] else "")]
            lines.append("\t".join("—" if v is None else str(v) for v in cells))
        for comparison in snapshot.get("historyComparisons",[]):
            lines += ["",f"{comparison['weeksAgo']}-week comparison against {comparison['baselineAt']}"]
            for r in rows:
                values=comparison["metricDeltas"].get(r["uid"],{})
                if values:
                    lines.append(r["name"]+": "+", ".join(f"{k} {v:+,}" for k,v in values.items()))
        self.own_report.configure(state="normal")
        self.own_report.delete("1.0","end")
        self.own_report.insert("1.0","\n".join(lines))
        self.own_report.configure(state="disabled")

    def _own_import(self) -> None:
        if self.own_active or self.session_id:
            self.own_status.configure(text="Finish the active capture before importing.")
            return
        aid=self.own_alliance_entry.get().strip()
        if not re.fullmatch(r"[a-fA-F0-9]{32}",aid):
            self.own_status.configure(text="Enter the exact monitored alliance ID first.")
            return
        name=filedialog.askopenfilename(filetypes=[("Mining JSONL","*.jsonl")])
        if not name:
            return
        self.own_status.configure(text="Reading exact-alliance records locally…")
        self.own_importing=True
        self.own_active=True
        self.own_pull.configure(state="disabled")
        def read() -> None:
            try:
                data=import_mining_jsonl(Path(name),aid)
                self.after(0,lambda:self._own_import_done(data))
            except Exception as error:
                self.after(0,lambda message=str(error):self._own_import_error(message))
        threading.Thread(target=read,daemon=True).start()

    def _own_import_error(self,message: str) -> None:
        self.own_importing=False
        self.own_active=False
        self.own_pull.configure(state="normal")
        self.own_status.configure(text="Import rejected; previous data retained: "+message)

    def _own_import_done(self,data: tuple) -> None:
        snapshot,profiles,roster=data
        try:
            history=APP_DATA_DIR/"power-history"
            history.mkdir(parents=True,exist_ok=True)
            prior=[]
            for path in history.glob("*.json"):
                try: prior.append(json.loads(path.read_text(encoding="utf-8")))
                except (OSError,ValueError): pass
            with_history(snapshot,prior)
            sid=self.store.start_session("Own Alliance Mining Import Local")
            write_exports(SESSIONS_DIR/sid/"power",snapshot,profiles,roster)
            (history/(sid+".json")).write_text(json.dumps(snapshot,ensure_ascii=False),encoding="utf-8")
            self.store.stop_session(sid)
            package=self.store.package(sid)
            self._own_display(snapshot)
            self.refresh_sessions()
            self.own_status.configure(text=f"Imported {snapshot['coverage']['roster']} exact-alliance records. Local ZIP: {package}")
        except Exception as error:
            self._own_import_error(str(error))
        finally:
            self.own_importing=False
            self.own_active=False
            self.own_pull.configure(state="normal")
