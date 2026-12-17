-- Dineamite Back Office.app: a stay-open applet that runs launch.sh.
-- build-app.sh compiles it and fills in LAUNCHER with this checkout's path.
-- Open: sets up the database the first time, starts the server, opens the browser.
-- Click the Dock icon again: opens the browser again. Quit: stops the server.

property launcher : "LAUNCHER"
property appTitle : "Dineamite Back Office"

on sh(args)
	return do shell script quoted form of launcher & " " & args
end sh

on succeeds(args)
	try
		sh(args)
		return true
	on error
		return false
	end try
end succeeds

-- Sends text to launch.sh on stdin. printf is a shell builtin, so the text
-- (a password) never shows in the process list.
on pipe(value, args)
	do shell script "printf %s " & quoted form of value & " | " & quoted form of launcher & " " & args
end pipe

-- Asks for the connection string, then the password (always when askPassword
-- is true, otherwise only when the Keychain doesn't have it yet).
on setUp(askPassword)
	set prompt to "Paste the database's connection string." & return & return & ¬
		"Supabase › your project › Connect › Session pooler › URI. Leave [YOUR-PASSWORD] in it: the password is asked next and kept in your Keychain."
	set answer to text returned of (display dialog prompt default answer sh("current-url") with title appTitle buttons {"Cancel", "Continue"} default button "Continue")
	pipe(answer, "save-url")
	if askPassword or succeeds("needs-password") then
		if (sh("current-url") contains "[YOUR-PASSWORD]") then
			set pw to text returned of (display dialog "The database password (Supabase › Project Settings › Database)." default answer "" with hidden answer with title appTitle buttons {"Cancel", "Save"} default button "Save")
			pipe(pw, "save-password")
		end if
	end if
end setUp

on startServer()
	repeat
		try
			sh("start")
			return
		on error msg number n
			if n is -128 then error number -128
			set choice to button returned of (display alert appTitle message msg as critical buttons {"Quit", "Change database or password…"} default button "Quit")
			if choice is "Quit" then error number -128
			setUp(true)
		end try
	end repeat
end startServer

on run
	try
		if succeeds("needs-setup") or succeeds("needs-password") then setUp(false)
		startServer()
	on error msg number n
		if n is not -128 then display alert appTitle message msg as critical
		quit
	end try
end run

on reopen
	try
		sh("open")
	on error msg
		display alert appTitle message msg as critical
	end try
end reopen

on quit
	try
		sh("stop")
	end try
	continue quit
end quit
