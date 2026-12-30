extends Sprite2D

var home := Vector2.ZERO
var phase := 0.0
var drift := 24.0
var age := 0.0

func _ready() -> void:
	texture = preload("res://art/glow.png")
	position = home

func _process(delta: float) -> void:
	age += delta
	var lantern := get_node("/root/Field/Lantern") as Node2D
	var offset := Vector2(cos(age * 0.7 + phase), sin(age * 1.1 + phase * 2.0)) * drift
	var pull := (lantern.position - home).limit_length(60.0)
	position = home + offset + pull * (0.5 + 0.5 * sin(age + phase))
	var near := clampf(1.0 - position.distance_to(lantern.position) / 400.0, 0.0, 1.0)
	modulate = Color(1.0, 0.85, 0.4, 0.35 + 0.65 * near)
	scale = Vector2.ONE * (0.6 + 0.4 * sin(age * 3.0 + phase))
