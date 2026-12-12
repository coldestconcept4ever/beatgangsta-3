path = "src/App.tsx"
with open(path, "r") as f:
    code = f.read()

# Let us replace the broken block between {(dawType === 'REAPER' || dawType === 'Reaper') && ( and the next critiques block
old_snippet_marker = "{(dawType === 'REAPER' || dawType === 'Reaper') && ("
if old_snippet_marker in code:
    parts = code.split(old_snippet_marker)
    header = parts[0] + old_snippet_marker
    rest = parts[1]
    
    # find where the second critiques block starts
    subparts = rest.split("{critiques.length > 0 && (user?.email == 'recognizemiracles@gmail.com'")
    if len(subparts) > 1:
        middle = """
                         <div className="flex flex-col gap-3">
                           {critiques.length > 0 && (
                             <div className="flex flex-col gap-2">
                               <button
                                 onClick={() => handlePushReaperSync(critiques[0])}
                                 disabled={isPushingReaperSync}
                                 className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${
                                   isPushingReaperSync
                                     ? 'bg-slate-400 text-white cursor-not-allowed'
                                     : theme === 'coldest' ? 'bg-sky-600 text-white hover:bg-sky-500 shadow-lg shadow-sky-500/20 active:scale-95' :
                                       theme === 'chef-mode' ? 'bg-orange-600 text-white hover:bg-orange-500 shadow-lg shadow-orange-500/20 active:scale-95' :
                                       theme === 'crazy-bird' ? 'bg-red-600 text-white hover:bg-red-500 shadow-lg shadow-red-500/20 active:scale-95' :
                                       'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 active:scale-95'
                                 }`}
                               >
                                 {isPushingReaperSync ? <Loader2 className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                                 {showSyncSuccess ? "SYNCCED TO CLOUD!" : "Push REAPER Sync"}
                               </button>
                             </div>
                           )}
"""
        new_rest = middle + "\n                           {critiques.length > 0 && (user?.email == 'recognizemiracles@gmail.com'" + subparts[1]
        code = header + new_rest

with open(path, "w") as f:
    f.write(code)

print("fix6 completed successfully")
