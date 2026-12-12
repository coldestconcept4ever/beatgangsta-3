path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

for i, l in enumerate(lines):
    if "dawType === 'REAPER'" in l or "dawType === 'Reaper'" in l:
        # replace from i to i + 50
        clean_block = [
            "                     {(dawType === 'REAPER' || dawType === 'Reaper') && (\n",
            "                       <div className=\"flex flex-col gap-3\">\n",
            "                         {critiques.length > 0 && (\n",
            "                           <div className=\"flex flex-col gap-2\">\n",
            "                             <button\n",
            "                               onClick={() => handlePushReaperSync(critiques[0])}\n",
            "                               disabled={isPushingReaperSync}\n",
            "                               className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${\n",
            "                                 isPushingReaperSync\n",
            "                                   ? 'bg-slate-400 text-white cursor-not-allowed'\n",
            "                                   : theme === 'coldest' ? 'bg-sky-600 text-white hover:bg-sky-500 shadow-lg shadow-sky-500/20 active:scale-95' :\n",
            "                                     theme === 'chef-mode' ? 'bg-orange-600 text-white hover:bg-orange-500 shadow-lg shadow-orange-500/20 active:scale-95' :\n",
            "                                     theme === 'crazy-bird' ? 'bg-red-600 text-white hover:bg-red-500 shadow-lg shadow-red-500/20 active:scale-95' :\n",
            "                                     'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 active:scale-95'\n",
            "                               }`}\n",
            "                             >\n",
            "                               {isPushingReaperSync ? <Loader2 className=\"w-3 h-3 animate-spin\" /> : <Zap className=\"w-3 h-3\" />}\n",
            "                               {showSyncSuccess ? \"SYNCCED TO CLOUD!\" : \"Push REAPER Sync\"}\n",
            "                             </button>\n",
            "                           </div>\n",
            "                         )}\n",
            "                         {critiques.length > 0 && (user?.email == 'recognizemiracles@gmail.com' || user?.email == 'coldestconcept@gmail.com' || user?.email == 'ruhedramarkprod@gmail.com') && (\n",
            "                           <div className=\"flex flex-col gap-2\">\n",
            "                             <button\n",
            "                               onClick={handlePushExhaustiveJSFXSync}\n",
            "                               disabled={isPushingReaperSync}\n",
            "                               className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${\n",
            "                                 theme === 'coldest'\n",
            "                                   ? isPushingReaperSync ? 'bg-slate-200 text-slate-400' : 'bg-red-500 text-white hover:bg-red-650 shadow-md active:scale-95'\n",
            "                                   : isPushingReaperSync ? 'bg-zinc-800 text-zinc-500' : 'bg-red-600 text-white hover:bg-red-550 shadow-md active:scale-95'\n",
            "                               }`}\n",
            "                             >\n",
            "                               {isPushingReaperSync ? <Loader2 className=\"w-3 h-3 animate-spin\" /> : <Zap className=\"w-3 h-3 text-yellow-300\" />}\n",
            "                               {showSyncSuccess ? \"SYNCCED EXHAUSTIVE TEST!\" : \"Push EXHAUSTIVE JSFX SYNC TEST\"}\n",
            "                             </button>\n",
            "                           </div>\n",
            "                         )}\n\n",
            "                         {reaperSyncPin && (\n",
            "                           <div className={`flex items-center justify-center gap-3 px-4 py-2 rounded-2xl border-2 border-dashed animate-in fade-in slide-in-from-top-2 duration-300 ${\n",
            "                             theme === 'coldest' ? 'bg-sky-500/10 border-sky-500/30 text-sky-500' :\n",
            "                             theme === 'chef-mode' ? 'bg-orange-500/10 border-orange-500/30 text-orange-500' :\n",
            "                             theme === 'crazy-bird' ? 'bg-red-500/10 border-red-500/30 text-red-400' :\n",
            "                             'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'\n",
            "                           }`}>n",
            "                       </div>\n",
            "                     )}\n"
        ]
        # find where reaperPin div ends or next block
        # let us find index of `AI MIX CRITIQUE & REAPER SYNC` or similar, or count brackets
        end = i + 35
        lines[i : end] = clean_block
        break

with open(path, "w") as f:
    f.writelines(lines)
print("fix10 index replacement completed")
