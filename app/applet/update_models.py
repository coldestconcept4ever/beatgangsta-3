with open("src/services/geminiService.ts", "r") as f:
    code1 = f.read()

code1 = code1.replace("gemini-3.1-pro-preview", "gemini-2.5-flash")

with open("src/services/geminiService.ts", "w") as f:
    f.write(code1)

with open("server.ts", "r") as f:
    code2 = f.read()

code2 = code2.replace("gemini-3.1-pro-preview", "gemini-2.5-flash")
code2 = code2.replace("gemini-4-hydrogen", "gemini-2.5-flash")

with open("server.ts", "w") as f:
    f.write(code2)

print("Updated models successfully to gemini-2.5-flash")
