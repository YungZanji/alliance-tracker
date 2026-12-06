"""Windows CI layout smoke test. Never attaches to or sends requests to the game."""
import os
import gc
import faulthandler
faulthandler.dump_traceback_later(90,exit=True)
import tempfile
from pathlib import Path

with tempfile.TemporaryDirectory() as tmp:
    os.environ["LOCALAPPDATA"]=tmp
    from app_own_alliance_v186 import App
    import customtkinter as ctk
    import tkinter
    import traceback
    import sys
    def fail_callback(exc,val,tb):
        traceback.print_exception(exc,val,tb,file=sys.__stderr__)
        sys.__stderr__.flush()
        os._exit(1)
    tkinter.Tk.report_callback_exception=staticmethod(fail_callback)
    print("Constructing desktop UI",flush=True)
    app=App()
    print("Desktop UI constructed",flush=True)
    try:
        app.capture.attach=lambda *a,**k: (_ for _ in ()).throw(AssertionError("UI test must not attach"))
        for width,height in [(980,650),(1160,750),(1450,900)]:
            print(f"Checking window {width}x{height}",flush=True)
            app.geometry(f"{width}x{height}")
            app.update_idletasks()
            for key,page in app.pages.items():
                assert isinstance(page,ctk.CTkScrollableFrame),key
                app.show(key)
                app.update_idletasks()
                assert page._parent_canvas.winfo_width()>0,key
                assert page._parent_canvas.winfo_height()>0,key
        import time
        time.sleep(.15)
        app.update()
        app.show("power")
        app.update_idletasks()
        app.pages["power"]._parent_canvas.yview_moveto(1)
        app.update_idletasks()
        assert app.own_pull.winfo_exists()
        assert "36C GROWTH" in app.direct_previous_button.cget("text")
        print("Verified scrollable page construction and resizing at three window sizes without game attachment.")
    finally:
        app.destroy()
        gc.collect()
        faulthandler.cancel_dump_traceback_later()
