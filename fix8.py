path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

# lines 9663 to 9679
reaper_block = [
    "                           {critiques.length > 0 && (\n",
    "                             <div className=\"flex flex-col gap-2\">\n",
    "                               <button\n",
    "                                 onClick={() => handlePushReaperSync(critiques[0])}\n",
    "                                 disabled={isPushingReaperSync}\n",
    "                                 className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${\n",
    "                                   isPushingReaperSync\n",
    "                                     ? '\''bg-slate-400 text-white cursor-not-allowed'\''\n",
    "                                     : theme === '\''coldest'\'' ? '\''bg-sky-600 text-white hover:bg-sky-500 shadow-lg shadow-sky-500/20 active:scale-95'\'' :\n",
    "                                       theme === '\''chef-mode'\'' ? '\''bg-orange-600 text-white hover:bg-orange-500 shadow-lg shadow-orange-500/20 active:scale-95'\'' :\n",
    "                                       theme === '\''crazy-bird'\'' ? '\''bg-red-600 text-white hover:bg-red-500 shadow-lg shadow-red-500/20 active:scale-95'\'' :\n",
    "                                       '\''bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 active:scale-95'\''\n",
    "                                 }`}\n",
    "                               >\n",
    "                                 {isPushingReaperSync ? <Loader2 className=\"w-3 h-3 animate-spin\" /> : <Zap className=\"w-3 h-3\" />}\n",
    "                                 {showSyncSuccess ? \"SYNCCED TO CLOUD!\" : \"Push REAPER Sync\"}\n",
    "                               </button>\n",
    "                             </div>\n",
    "                           )}\n"
]

lines[9663 : 9680] = reaper_block

with open(path, "w") as f:
    f.writelines(lines)
print("fix8 completed successfully")
