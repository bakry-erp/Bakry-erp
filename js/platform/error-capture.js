window.uncaughtErrors = [];
        window.onerror = function(message, source, lineno, colno, error) {
            window.uncaughtErrors.push(message + " (" + source + ":" + lineno + ":" + colno + ")");
            return false;
        };
