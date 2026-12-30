extends Node2D

@export var firefly_scene: PackedScene
@export var count := 2000

func _ready() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	var area := get_viewport_rect().size
	for i in count:
		var firefly := firefly_scene.instantiate()
		firefly.home = Vector2(rng.randf() * area.x, rng.randf() * area.y)
		firefly.phase = rng.randf() * TAU
		add_child(firefly)
